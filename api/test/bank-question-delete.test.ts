import assert from 'node:assert/strict';
import { after, describe, it } from 'node:test';
import { closeRedis } from '../src/lib/redis.js';
import { disconnectPrisma, prisma } from '../src/lib/prisma.js';
import { getTestApp, request } from './helpers.js';

async function accessTokenFor(email: string, orgSlug: string) {
  const app = await getTestApp();
  const signIn = await request(app, 'POST', '/api/auth/sign-in', {
    body: { email, password: 'Password123!' },
  });
  const data = (signIn.body as { data: Record<string, unknown> }).data;

  if (data.status === 'authenticated') {
    return (data.session as { accessToken: string }).accessToken;
  }

  const orgs = data.organizations as { id: string; slug: string }[];
  const org = orgs.find((o) => o.slug === orgSlug) ?? orgs[0]!;
  const selected = await request(app, 'POST', '/api/auth/select-organization', {
    body: { selectionToken: data.selectionToken, organizationId: org.id },
  });
  return (selected.body as { data: { session: { accessToken: string } } }).data.session.accessToken;
}

async function createBankQuestion(organizationId: string, bankId: string, code: string) {
  const question = await prisma.question.create({
    data: {
      organizationId,
      bankId,
      code,
      type: 'single_mcq',
      question: `Delete test ${code}`,
      points: 1,
    },
  });
  const version = await prisma.questionVersion.create({
    data: {
      organizationId,
      questionId: question.id,
      version: 1,
      type: 'single_mcq',
      question: question.question,
      points: 1,
      answerKey: { correctLabels: ['A'] },
    },
  });
  return { question, version };
}

describe('bank question delete', () => {
  const stamp = Date.now().toString(36);
  let organizationId = '';
  let bankId = '';
  let activityId = '';
  let participantId = '';

  after(async () => {
    if (activityId) {
      await prisma.attempt.deleteMany({ where: { activityId } });
      await prisma.activity.delete({ where: { id: activityId } }).catch(() => undefined);
    }
    if (bankId) {
      await prisma.questionBank.delete({ where: { id: bankId } }).catch(() => undefined);
    }
    await closeRedis();
    await disconnectPrisma();
  });

  it('deletes unused questions singly and in bulk, and blocks answered ones', async () => {
    const app = await getTestApp();
    const token = await accessTokenFor('admin@brainpulses.com', 'nextgeninnov8');
    const organization = await prisma.organization.findUniqueOrThrow({
      where: { slug: 'nextgeninnov8' },
    });
    organizationId = organization.id;
    const participant = await prisma.participant.findFirstOrThrow({
      where: { organizationId },
    });
    participantId = participant.id;

    const bank = await prisma.questionBank.create({
      data: {
        organizationId,
        kind: 'quiz',
        code: `QB-DEL-${stamp}`,
        name: 'Question delete test',
        origin: 'reusable',
      },
    });
    bankId = bank.id;

    const unused = await createBankQuestion(organizationId, bankId, `QD-U-${stamp}`);
    const bulkA = await createBankQuestion(organizationId, bankId, `QD-A-${stamp}`);
    const bulkB = await createBankQuestion(organizationId, bankId, `QD-B-${stamp}`);
    const answered = await createBankQuestion(organizationId, bankId, `QD-R-${stamp}`);

    const activity = await prisma.activity.create({
      data: {
        organizationId,
        kind: 'quiz',
        code: `QZ-DEL-${stamp}`,
        name: 'Question delete test',
      },
    });
    activityId = activity.id;
    const attempt = await prisma.attempt.create({
      data: {
        organizationId,
        activityId,
        participantId,
        startedAt: new Date(),
        deadlineAt: new Date(Date.now() + 60_000),
        questionOrder: [answered.version.id],
      },
    });
    await prisma.attemptResponse.create({
      data: {
        organizationId,
        attemptId: attempt.id,
        questionVersionId: answered.version.id,
        answer: { selectedLabels: ['A'] },
        revision: 1,
      },
    });

    const single = await request(
      app,
      'DELETE',
      `/api/banks/${bankId}/questions/${unused.question.id}`,
      {
        headers: { authorization: `Bearer ${token}` },
        body: { password: 'Password123!' },
      },
    );
    assert.equal(single.status, 204);
    assert.equal(await prisma.question.count({ where: { id: unused.question.id } }), 0);

    const blocked = await request(
      app,
      'DELETE',
      `/api/banks/${bankId}/questions/${answered.question.id}`,
      {
        headers: { authorization: `Bearer ${token}` },
        body: { password: 'Password123!' },
      },
    );
    assert.equal(blocked.status, 409);
    assert.equal(await prisma.question.count({ where: { id: answered.question.id } }), 1);

    const bulkBlocked = await request(app, 'POST', `/api/banks/${bankId}/questions/bulk-delete`, {
      headers: { authorization: `Bearer ${token}` },
      body: {
        ids: [bulkA.question.id, answered.question.id],
        password: 'Password123!',
      },
    });
    assert.equal(bulkBlocked.status, 409);
    assert.equal(await prisma.question.count({ where: { id: bulkA.question.id } }), 1);

    const bulk = await request(app, 'POST', `/api/banks/${bankId}/questions/bulk-delete`, {
      headers: { authorization: `Bearer ${token}` },
      body: {
        ids: [bulkA.question.id, bulkB.question.id],
        password: 'Password123!',
      },
    });
    assert.equal(bulk.status, 200);
    assert.deepEqual((bulk.body as { data: { deleted: number } }).data, { deleted: 2 });
    assert.equal(
      await prisma.question.count({
        where: { id: { in: [bulkA.question.id, bulkB.question.id] } },
      }),
      0,
    );

    const foreignOrg = await prisma.organization.findUniqueOrThrow({ where: { slug: 'greycaps' } });
    const foreignBank = await prisma.questionBank.create({
      data: {
        organizationId: foreignOrg.id,
        kind: 'quiz',
        code: `QB-DEL-F-${stamp}`,
        name: 'Foreign delete bank',
        origin: 'reusable',
      },
    });
    try {
      const denied = await request(
        app,
        'DELETE',
        `/api/banks/${foreignBank.id}/questions/${answered.question.id}`,
        {
          headers: { authorization: `Bearer ${token}` },
          body: { password: 'Password123!' },
        },
      );
      assert.equal(denied.status, 404);
    } finally {
      await prisma.questionBank.delete({ where: { id: foreignBank.id } }).catch(() => undefined);
    }
  });
});
