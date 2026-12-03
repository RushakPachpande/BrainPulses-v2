import assert from 'node:assert/strict';
import { after, describe, it } from 'node:test';
import { encryptSecret } from '../src/lib/secret-box.js';
import { disconnectPrisma, prisma } from '../src/lib/prisma.js';
import { closeRedis } from '../src/lib/redis.js';
import { encryptionKey } from '../src/modules/mail/config.js';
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

describe('email account delete', () => {
  after(async () => {
    await closeRedis();
    await disconnectPrisma();
  });

  it('fails pending logs, clears form and rule refs, and keeps sent history', async () => {
    const token = await accessTokenFor('admin@brainpulses.com', 'nextgeninnov8');
    const organization = await prisma.organization.findUniqueOrThrow({
      where: { slug: 'nextgeninnov8' },
    });
    const form = await prisma.contestRegistrationForm.findFirstOrThrow({
      where: { organizationId: organization.id },
      select: { id: true, rules: true },
    });

    const account = await prisma.emailAccount.create({
      data: {
        organizationId: organization.id,
        name: `Delete test ${Date.now()}`,
        provider: 'microsoft',
        clientId: 'delete-test-client',
        clientSecretEncrypted: encryptSecret('delete-test-secret', encryptionKey()),
        tenantId: 'tenant-id',
        senderName: 'Delete Test',
        connectionStatus: 'connected',
        connectedAddress: 'delete-test@example.com',
        refreshTokenEncrypted: encryptSecret('refresh', encryptionKey()),
      },
    });

    const previousRules = form.rules;
    await prisma.contestRegistrationForm.update({
      where: { id: form.id },
      data: {
        emailAccountId: account.id,
        rules: [
          {
            id: 'delete-scrub-rule',
            joins: [],
            conditions: [],
            activityIds: [],
            email: {
              enabled: true,
              subject: 'Rule mail',
              body: '<p>Hi</p>',
              accountId: account.id,
            },
          },
        ],
      },
    });

    const stamp = Date.now();
    const participant = await prisma.participant.create({
      data: {
        organizationId: organization.id,
        name: 'Delete Mail',
        firstName: 'Delete',
        lastName: 'Mail',
        email: `delete-mail-${stamp}@example.com`,
        code: `DM${String(stamp).slice(-8)}`,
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
        accountId: account.id,
        kind: 'registration',
        status: 'pending',
      },
    });
    const sent = await prisma.contestEmailLog.create({
      data: {
        organizationId: organization.id,
        formId: form.id,
        submissionId: submission.id,
        accountId: account.id,
        kind: 'resend',
        status: 'sent',
        sentAt: new Date(),
      },
    });

    const app = await getTestApp();
    const response = await request(app, 'DELETE', `/api/settings/email-accounts/${account.id}`, {
      headers: { authorization: `Bearer ${token}` },
      body: { password: 'Password123!' },
    });
    assert.equal(response.status, 200);

    assert.equal(await prisma.emailAccount.findFirst({ where: { id: account.id } }), null);
    const pendingAfter = await prisma.contestEmailLog.findUniqueOrThrow({
      where: { id: pending.id },
    });
    assert.equal(pendingAfter.status, 'failed');
    assert.equal(pendingAfter.reason, 'Sending account was deleted.');
    assert.equal(pendingAfter.accountId, null);

    const sentAfter = await prisma.contestEmailLog.findUniqueOrThrow({ where: { id: sent.id } });
    assert.equal(sentAfter.status, 'sent');
    assert.equal(sentAfter.accountId, null);

    const formAfter = await prisma.contestRegistrationForm.findUniqueOrThrow({
      where: { id: form.id },
      select: { emailAccountId: true, rules: true },
    });
    assert.equal(formAfter.emailAccountId, null);
    const rules = formAfter.rules as Array<{ email?: { accountId?: string | null } }>;
    assert.equal(rules[0]?.email?.accountId, null);

    await prisma.contestEmailLog.deleteMany({
      where: { id: { in: [pending.id, sent.id] } },
    });
    await prisma.contestFormSubmission.delete({ where: { id: submission.id } });
    await prisma.participant.delete({ where: { id: participant.id } });
    await prisma.contestRegistrationForm.update({
      where: { id: form.id },
      data: { rules: previousRules ?? [] },
    });
  });

  it('rejects delete without the admin password', async () => {
    const token = await accessTokenFor('admin@brainpulses.com', 'nextgeninnov8');
    const organization = await prisma.organization.findUniqueOrThrow({
      where: { slug: 'nextgeninnov8' },
    });
    const account = await prisma.emailAccount.create({
      data: {
        organizationId: organization.id,
        name: `Password gate ${Date.now()}`,
        provider: 'google',
        clientId: 'password-gate-client',
        clientSecretEncrypted: encryptSecret('secret', encryptionKey()),
        senderName: 'Password Gate',
      },
    });
    const app = await getTestApp();
    const wrong = await request(app, 'DELETE', `/api/settings/email-accounts/${account.id}`, {
      headers: { authorization: `Bearer ${token}` },
      body: { password: 'not-it' },
    });
    assert.equal(wrong.status, 401);
    assert.ok(await prisma.emailAccount.findFirst({ where: { id: account.id } }));
    await prisma.emailAccount.delete({ where: { id: account.id } });
  });
});
