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
  };
}

function roleKeys(body: unknown) {
  return (body as { data: { roleKey: string; email: string }[] }).data;
}

describe('user roles', () => {
  it('hides super admins from admins and blocks creating one', async () => {
    const app = await getTestApp();
    const admin = await tokenFor('admin@brainpulses.com');
    const superAdmin = await tokenFor('superadmin@brainpulses.com');

    const hidden = await request(app, 'GET', '/api/users?limit=100', { headers: admin.headers });
    assert.equal(hidden.status, 200);
    const adminRows = roleKeys(hidden.body);
    assert.equal(
      adminRows.some((row) => row.roleKey === 'super_admin'),
      false,
    );
    assert.equal(
      adminRows.some((row) => row.email === 'superadmin@brainpulses.com'),
      false,
    );

    const visible = await request(app, 'GET', '/api/users?limit=100', {
      headers: superAdmin.headers,
    });
    assert.equal(visible.status, 200);
    assert.equal(
      roleKeys(visible.body).some((row) => row.roleKey === 'super_admin'),
      true,
    );

    const blocked = await request(app, 'POST', '/api/users/invite', {
      headers: admin.headers,
      body: {
        name: 'Not Allowed',
        email: `super-blocked-${Date.now()}@brainpulses.com`,
        password: 'Password123!',
        role: 'super_admin',
        assessmentAccess: 'full',
        quizAccess: 'none',
      },
    });
    assert.equal(blocked.status, 403);
  });
});
