import assert from 'node:assert/strict';
import { after, describe, it } from 'node:test';
import { disconnectPrisma, prisma } from '../src/lib/prisma.js';
import { closeRedis } from '../src/lib/redis.js';
import {
  MAIL_JOB_PRIORITY,
  markMailLogFailed,
  PENDING_REQUEUE_BATCH,
  renderEmail,
  requeuePending,
} from '../src/modules/mail/deliver.js';
import { SAMPLE_PLACEHOLDERS } from '../src/modules/mail/placeholders.js';

describe('registration mail queue hardening', () => {
  after(async () => {
    await closeRedis();
    await disconnectPrisma();
  });

  it('keeps mail priority ahead of the default bulk-job priority', () => {
    assert.equal(MAIL_JOB_PRIORITY, 1);
    assert.ok(PENDING_REQUEUE_BATCH >= 20);
  });

  it('renders each participant from their own placeholders', () => {
    const template = {
      subject: 'ID {registration_id}',
      body: '<p>{name} / {registration_id}</p>',
    };
    const a = renderEmail(template, {
      ...SAMPLE_PLACEHOLDERS,
      name: 'Alice',
      registration_id: 'BP11111111',
    });
    const b = renderEmail(template, {
      ...SAMPLE_PLACEHOLDERS,
      name: 'Bob',
      registration_id: 'BP22222222',
    });
    assert.equal(a.subject, 'ID BP11111111');
    assert.equal(b.subject, 'ID BP22222222');
    assert.match(a.html, /Alice/);
    assert.match(b.html, /Bob/);
    assert.equal(a.html.includes('BP22222222'), false);
    assert.equal(b.html.includes('BP11111111'), false);
  });

  it('marks a queued log failed without touching a sent log', async () => {
    const organization = await prisma.organization.findUniqueOrThrow({
      where: { slug: 'nextgeninnov8' },
    });
    const form = await prisma.contestRegistrationForm.findFirstOrThrow({
      where: { organizationId: organization.id },
      select: { id: true },
    });
    const stamp = Date.now();
    const participant = await prisma.participant.create({
      data: {
        organizationId: organization.id,
        name: 'Queue Harden',
        firstName: 'Queue',
        lastName: 'Harden',
        email: `queue-harden-${stamp}@example.com`,
        code: `QH${String(stamp).slice(-8)}`,
      },
    });
    const submission = await prisma.contestFormSubmission.create({
      data: {
        organizationId: organization.id,
        formId: form.id,
        participantId: participant.id,
        email: participant.email,
        answers: {},
      },
    });
    const queued = await prisma.contestEmailLog.create({
      data: {
        organizationId: organization.id,
        formId: form.id,
        submissionId: submission.id,
        kind: 'registration',
        status: 'queued',
      },
    });
    const sent = await prisma.contestEmailLog.create({
      data: {
        organizationId: organization.id,
        formId: form.id,
        submissionId: submission.id,
        kind: 'resend',
        status: 'sent',
        sentAt: new Date(),
      },
    });

    await markMailLogFailed(queued.id, organization.id, 'Worker boom');
    const queuedAfter = await prisma.contestEmailLog.findUniqueOrThrow({
      where: { id: queued.id },
    });
    assert.equal(queuedAfter.status, 'failed');
    assert.equal(queuedAfter.reason, 'Worker boom');

    await markMailLogFailed(sent.id, organization.id, 'Should not apply');
    const sentAfter = await prisma.contestEmailLog.findUniqueOrThrow({ where: { id: sent.id } });
    assert.equal(sentAfter.status, 'sent');
    assert.equal(sentAfter.reason, null);

    await prisma.contestEmailLog.deleteMany({ where: { id: { in: [queued.id, sent.id] } } });
    await prisma.contestFormSubmission.delete({ where: { id: submission.id } });
    await prisma.participant.delete({ where: { id: participant.id } });
  });

  it('requeues pending mail logs until the batch is empty', async () => {
    const organization = await prisma.organization.findUniqueOrThrow({
      where: { slug: 'nextgeninnov8' },
    });
    const form = await prisma.contestRegistrationForm.findFirstOrThrow({
      where: { organizationId: organization.id },
      select: { id: true },
    });
    const stamp = Date.now();
    const participant = await prisma.participant.create({
      data: {
        organizationId: organization.id,
        name: 'Pending Drain',
        firstName: 'Pending',
        lastName: 'Drain',
        email: `pending-drain-${stamp}@example.com`,
        code: `PD${String(stamp).slice(-8)}`,
      },
    });
    const submission = await prisma.contestFormSubmission.create({
      data: {
        organizationId: organization.id,
        formId: form.id,
        participantId: participant.id,
        email: participant.email,
        answers: {},
      },
    });
    const pending = await prisma.contestEmailLog.create({
      data: {
        organizationId: organization.id,
        formId: form.id,
        submissionId: submission.id,
        kind: 'registration',
        status: 'pending',
        reason: 'Waiting to send.',
      },
    });

    const result = await requeuePending(organization.id);
    assert.ok(result.enqueued >= 1);

    const after = await prisma.contestEmailLog.findUniqueOrThrow({ where: { id: pending.id } });
    assert.notEqual(after.status, 'pending');

    await prisma.contestEmailLog.deleteMany({ where: { id: pending.id } });
    await prisma.contestFormSubmission.delete({ where: { id: submission.id } });
    await prisma.participant.delete({ where: { id: participant.id } });
  });
});
