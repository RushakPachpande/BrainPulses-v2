import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { prisma } from '../src/lib/prisma.js';
import { signAccessToken } from '../src/lib/jwt.js';
import { getTestApp, request } from './helpers.js';

async function tokenFor(email: string) {
  const user = await prisma.user.findUniqueOrThrow({ where: { email } });
  const membership = await prisma.membership.findFirstOrThrow({
    where: { userId: user.id, isActive: true, organization: { isActive: true } },
    orderBy: { createdAt: 'asc' },
  });
  return {
    headers: {
      authorization: `Bearer ${signAccessToken({
        sub: user.id,
        organizationId: membership.organizationId,
        membershipId: membership.id,
        role: membership.role,
        assessmentAccess: membership.assessmentAccess,
        quizAccess: membership.quizAccess,
      })}`,
    },
    organizationId: membership.organizationId,
    userId: user.id,
  };
}

describe('audit admins', () => {
  it('hides audit admins from staff and lets an audit admin manage only that role', async () => {
    const app = await getTestApp();
    const admin = await tokenFor('admin@brainpulses.com');
    const superAdmin = await tokenFor('superadmin@brainpulses.com');
    const audit = await tokenFor('auditadmin@brainpulses.com');
    const hiddenMembership = await prisma.membership.findFirstOrThrow({
      where: { userId: audit.userId, organizationId: admin.organizationId, role: 'audit_admin' },
    });

    for (const actor of [admin, superAdmin]) {
      const log = await request(app, 'GET', '/api/staff-audit', { headers: actor.headers });
      assert.equal(log.status, 403);
      const missing = await request(app, 'GET', `/api/users/${hiddenMembership.id}`, {
        headers: actor.headers,
      });
      assert.equal(missing.status, 404);
      const listed = await request(app, 'GET', '/api/users?limit=100', { headers: actor.headers });
      assert.equal(listed.status, 200);
      const emails = (listed.body as { data: { email: string }[] }).data.map((row) => row.email);
      assert.equal(emails.includes('auditadmin@brainpulses.com'), false);
    }

    const readable = await request(app, 'GET', '/api/staff-audit?limit=1', {
      headers: audit.headers,
    });
    assert.equal(readable.status, 200);

    const invite = await request(app, 'POST', '/api/users/invite', {
      headers: audit.headers,
      body: {
        name: 'Should Fail',
        email: 'not-an-admin@brainpulses.com',
        password: 'Password123!',
        role: 'admin',
      },
    });
    assert.equal(invite.status, 403);

    const email = `audit-${Date.now()}@brainpulses.com`;
    const created = await request(app, 'POST', '/api/audit-admins', {
      headers: audit.headers,
      body: { name: 'Second Audit', email, password: 'Password123!', isActive: true },
    });
    assert.equal(created.status, 201);
    const createdUser = await prisma.user.findUniqueOrThrow({
      where: { email },
      include: { memberships: true },
    });
    try {
      assert.ok(createdUser.memberships.length >= 2);
      assert.ok(createdUser.memberships.every((membership) => membership.role === 'audit_admin'));
      const staffInvite = await request(app, 'POST', '/api/users/invite', {
        headers: superAdmin.headers,
        body: {
          name: 'Second Audit',
          email,
          password: 'Password123!',
          role: 'admin',
        },
      });
      assert.equal(staffInvite.status, 409);
    } finally {
      await prisma.user.delete({ where: { id: createdUser.id } });
    }
  });
});
