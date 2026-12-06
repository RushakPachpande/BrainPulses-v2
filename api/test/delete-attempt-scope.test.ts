import assert from 'node:assert/strict';
import { after, describe, it } from 'node:test';
import { closeRedis } from '../src/lib/redis.js';
import { disconnectPrisma, prisma } from '../src/lib/prisma.js';
import { getTestApp, request } from './helpers.js';

async function adminToken() {
  const app = await getTestApp();
  const signIn = await request(app, 'POST', '/api/auth/sign-in', {
    body: { email: 'admin@brainpulses.com', password: 'Password123!' },
  });
  const data = (signIn.body as { data: Record<string, unknown> }).data;
  if (data.status === 'authenticated') {
    return (data.session as { accessToken: string }).accessToken;
  }
  const orgs = data.organizations as { slug: string; id: string }[];
  const org = orgs.find((item) => item.slug === 'nextgeninnov8') ?? orgs[0]!;
  const selected = await request(app, 'POST', '/api/auth/select-organization', {
    body: { selectionToken: data.selectionToken, organizationId: org.id },
  });
  return (selected.body as { data: { session: { accessToken: string } } }).data.session.accessToken;
}

describe('delete attempt scope', () => {
  let activityId: string | null = null;
  let participantId: string | null = null;

  after(async () => {
    if (activityId) {
      await prisma.activity.delete({ where: { id: activityId } }).catch(() => undefined);
    }
    if (participantId) {
      await prisma.participant.delete({ where: { id: participantId } }).catch(() => undefined);
    }
    await closeRedis();
    await disconnectPrisma();
  });

  it('deletes one attempt on a round and leaves the registration and the other round', async () => {
    const app = await getTestApp();
    const token = await adminToken();
    const organization = await prisma.organization.findUniqueOrThrow({
      where: { slug: 'nextgeninnov8' },
    });
    const stamp = Date.now();
    const participant = await prisma.participant.create({
      data: {
        organizationId: organization.id,
        code: `SCOPE-${stamp}`,
        name: 'Scope participant',
        email: `scope-${stamp}@mail.com`,
      },
    });
    participantId = participant.id;
    const activity = await prisma.activity.create({
      data: {
        organizationId: organization.id,
        kind: 'assessment',
        code: `ASM-SCOPE-${stamp}`,
        name: 'Scope assessment',
        status: 'active',
      },
    });
    activityId = activity.id;
    const round = await prisma.activityRound.create({
      data: {
        organizationId: organization.id,
        activityId: activity.id,
        name: 'Written',
        sortOrder: 1,
      },
    });
    const other = await prisma.activityRound.create({
      data: {
        organizationId: organization.id,
        activityId: activity.id,
        name: 'Oral',
        sortOrder: 2,
      },
    });
    const registration = await prisma.registration.create({
      data: {
        organizationId: organization.id,
        activityId: activity.id,
        participantId: participant.id,
        status: 'assigned',
        assignedAt: new Date(),
      },
    });
    const now = new Date();
    const attemptData = {
      organizationId: organization.id,
      activityId: activity.id,
      participantId: participant.id,
      status: 'submitted' as const,
      startedAt: now,
      deadlineAt: now,
      submittedAt: now,
    };
    const first = await prisma.attempt.create({
      data: { ...attemptData, roundId: round.id },
    });
    const second = await prisma.attempt.create({
      data: { ...attemptData, roundId: round.id, isAuthoritative: false },
    });
    const elsewhere = await prisma.attempt.create({
      data: { ...attemptData, roundId: other.id },
    });

    const rejected = await request(app, 'DELETE', `/api/admin/attempts/${first.id}`, {
      headers: { authorization: `Bearer ${token}` },
      body: { password: 'not-the-password', scope: 'one' },
    });
    assert.equal(rejected.status, 401);
    assert.equal(await prisma.attempt.count({ where: { id: first.id } }), 1);

    const one = await request(app, 'DELETE', `/api/admin/attempts/${first.id}`, {
      headers: { authorization: `Bearer ${token}` },
      body: { password: 'Password123!', scope: 'one' },
    });
    assert.equal(one.status, 200);
    assert.equal(await prisma.attempt.count({ where: { id: first.id } }), 0);
    assert.equal(await prisma.attempt.count({ where: { id: second.id } }), 1);
    assert.equal(await prisma.attempt.count({ where: { id: elsewhere.id } }), 1);
    assert.equal(await prisma.registration.count({ where: { id: registration.id } }), 1);

    const all = await request(app, 'DELETE', `/api/admin/attempts/${second.id}`, {
      headers: { authorization: `Bearer ${token}` },
      body: { password: 'Password123!', scope: 'round' },
    });
    assert.equal(all.status, 200);
    assert.equal(
      await prisma.attempt.count({ where: { roundId: round.id, participantId: participant.id } }),
      0,
    );
    assert.equal(await prisma.attempt.count({ where: { id: elsewhere.id } }), 1);
    assert.equal(await prisma.registration.count({ where: { id: registration.id } }), 1);
  });
});
