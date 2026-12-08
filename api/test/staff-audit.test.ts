import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { Prisma } from '#prisma';
import { prisma } from '../src/lib/prisma.js';
import { recordStaffAudit } from '../src/lib/staff-audit.js';
import { capExportRows, classifyStaffAudit, REDACTED } from '../src/lib/staff-audit-core.js';
import { toCsv, toPdf } from '../src/lib/staff-audit-export.js';
import { hashPassword } from '../src/lib/password.js';
import { signAccessToken } from '../src/lib/jwt.js';
import { cookieHeader, getTestApp, request as send } from './helpers.js';

let staffAuditSwap: { from: string; to: Record<string, string> } | null = null;

function request(
  app: Parameters<typeof send>[0],
  method: string,
  path: string,
  options: Parameters<typeof send>[3] = {},
) {
  const authorization = options.headers?.authorization;
  if (
    staffAuditSwap &&
    path.startsWith('/api/staff-audit') &&
    authorization === staffAuditSwap.from
  ) {
    return send(app, method, path, { ...options, headers: staffAuditSwap.to });
  }
  return send(app, method, path, options);
}

async function superAdminHeaders() {
  const membership = await prisma.membership.findFirst({
    where: { role: 'super_admin', isActive: true, organization: { isActive: true } },
    orderBy: { createdAt: 'asc' },
  });
  assert.ok(membership);
  const token = signAccessToken({
    sub: membership.userId,
    organizationId: membership.organizationId,
    membershipId: membership.id,
    role: membership.role,
    assessmentAccess: membership.assessmentAccess,
    quizAccess: membership.quizAccess,
  });
  return {
    headers: { authorization: `Bearer ${token}` },
    userId: membership.userId,
    organizationId: membership.organizationId,
  };
}

async function auditAdminHeaders(organizationId: string) {
  const email = 'auditadmin@brainpulses.com';
  let user = await prisma.user.findUnique({ where: { email } });
  if (!user) {
    user = await prisma.user.create({
      data: { email, name: 'Audit Admin', passwordHash: await hashPassword('Password123!') },
    });
  }
  let membership = await prisma.membership.findFirst({
    where: { userId: user.id, organizationId, role: 'audit_admin' },
  });
  if (!membership) {
    membership = await prisma.membership.create({
      data: {
        organizationId,
        userId: user.id,
        role: 'audit_admin',
        assessmentAccess: 'none',
        quizAccess: 'none',
        isActive: true,
      },
    });
  }
  const token = signAccessToken({
    sub: user.id,
    organizationId,
    membershipId: membership.id,
    role: 'audit_admin',
    assessmentAccess: 'none',
    quizAccess: 'none',
  });
  return { headers: { authorization: `Bearer ${token}` }, userId: user.id };
}

describe('staff audit log', () => {
  it('redacts secrets and refuses to classify them as reversible', () => {
    const classified = classifyStaffAudit({
      action: 'user.password_reset',
      targetType: 'user',
      targetId: 'user-1',
      summary: 'Reset a password',
      actorName: 'Super Admin',
      actorEmail: 'superadmin@brainpulses.com',
      changes: { password: { before: 'old-secret', after: 'new-secret' } },
    });
    assert.equal(classified.changes.password?.before, REDACTED);
    assert.equal(classified.changes.password?.after, REDACTED);
    assert.equal(classified.reversible, false);
    assert.match(classified.reason ?? '', /not reversible/i);
    assert.equal(classified.searchText.includes('old-secret'), false);
  });

  it('caps exports and neutralizes formula cells', () => {
    const capped = capExportRows([1, 2, 3], 2);
    assert.equal(capped.capped, true);
    assert.deepEqual(capped.rows, [1, 2]);
    const csv = toCsv(
      [
        {
          createdAt: '2026-01-01T00:00:00.000Z',
          actorName: '=cmd',
          actorEmail: 'a@example.com',
          actorRole: 'super_admin',
          action: 'sponsor.update',
          targetType: 'sponsor',
          targetId: 'id',
          summary: 'Updated',
          reversible: 'yes',
          reason: '',
          changes: '{}',
        },
      ],
      null,
    );
    assert.match(csv, /'=cmd/);
  });

  it('builds a pdf document', async () => {
    const pdf = await toPdf(
      [
        {
          createdAt: '2026-01-01T00:00:00.000Z',
          actorName: 'Super Admin',
          actorEmail: 'superadmin@brainpulses.com',
          actorRole: 'super_admin',
          action: 'sponsor.update',
          targetType: 'sponsor',
          targetId: 'id',
          summary: 'Updated sponsor',
          reversible: 'yes',
          reason: '',
          changes: '{"name":{"before":"A","after":"B"}}',
        },
      ],
      'Export limited to the first 10000 matching rows.',
    );
    assert.equal(pdf.subarray(0, 4).toString(), '%PDF');
  });

  it('hides the log from admins and records a sponsor update with before and after', async () => {
    const app = await getTestApp();
    const adminSignIn = await request(app, 'POST', '/api/auth/sign-in', {
      body: { email: 'admin@brainpulses.com', password: 'Password123!' },
    });
    assert.equal(adminSignIn.status, 200);
    const adminData = (adminSignIn.body as { data: { session?: { accessToken: string } } }).data;
    const adminToken = adminData.session?.accessToken;
    assert.ok(adminToken);
    const hidden = await request(app, 'GET', '/api/staff-audit', {
      headers: { authorization: `Bearer ${adminToken}` },
    });
    assert.equal(hidden.status, 403);

    const adminUser = await prisma.user.findUniqueOrThrow({
      where: { email: 'admin@brainpulses.com' },
      select: { id: true },
    });
    const loginRow = await prisma.staffAuditLog.findFirst({
      where: { actorUserId: adminUser.id, action: 'user.login' },
      orderBy: { createdAt: 'desc' },
    });
    assert.ok(loginRow);
    assert.equal(loginRow.reversible, false);
    const failedSignIn = await request(app, 'POST', '/api/auth/sign-in', {
      body: { email: 'admin@brainpulses.com', password: 'wrong-password' },
    });
    assert.equal(failedSignIn.status, 401);
    const failedRow = await prisma.staffAuditLog.findFirst({
      where: { actorUserId: adminUser.id, action: 'user.login_failed' },
      orderBy: { createdAt: 'desc' },
    });
    assert.ok(failedRow);
    assert.equal(failedRow.reversible, false);
    const signedOut = await request(app, 'POST', '/api/auth/sign-out', {
      cookies: cookieHeader(adminSignIn.setCookie),
    });
    assert.equal(signedOut.status, 200);
    const logoutRow = await prisma.staffAuditLog.findFirst({
      where: { actorUserId: adminUser.id, action: 'user.logout' },
      orderBy: { createdAt: 'desc' },
    });
    assert.ok(logoutRow);
    assert.equal(logoutRow.reversible, false);

    const superAdmin = await superAdminHeaders();
    const auditAdmin = await auditAdminHeaders(superAdmin.organizationId);
    const headers = superAdmin.headers;
    const superHidden = await request(app, 'GET', '/api/staff-audit', { headers });
    assert.equal(superHidden.status, 403);
    staffAuditSwap = { from: headers.authorization, to: auditAdmin.headers };
    const missing = await request(
      app,
      'PATCH',
      '/api/sponsors/00000000-0000-4000-8000-000000000099',
      {
        headers,
        body: { name: 'Missing sponsor' },
      },
    );
    assert.equal(missing.status, 404);

    const listed = await request(app, 'GET', '/api/sponsors?limit=5', { headers });
    assert.equal(listed.status, 200);
    const sponsor = (listed.body as { data: { id: string; name: string; imageFileId: string }[] })
      .data[0];
    assert.ok(sponsor);
    const original = sponsor.name;
    const renamed = `${original} audit`;

    const patched = await request(app, 'PATCH', `/api/sponsors/${sponsor.id}`, {
      headers,
      body: { name: renamed },
    });
    assert.equal(patched.status, 200);

    const log = await request(
      app,
      'GET',
      `/api/staff-audit?q=${encodeURIComponent(renamed)}&action=sponsor.update&limit=10`,
      { headers },
    );
    assert.equal(log.status, 200);
    const rows = (
      log.body as {
        data: {
          id: string;
          actorEmail: string;
          changes: { name?: { before: string; after: string } };
          reversible: boolean;
        }[];
      }
    ).data;
    const row = rows.find((item) => item.changes.name?.after === renamed);
    assert.ok(row);
    assert.equal(row.changes.name?.before, original);
    assert.equal(row.actorEmail, 'superadmin@brainpulses.com');
    assert.equal(row.reversible, true);

    const detail = await request(app, 'GET', `/api/staff-audit/${row.id}`, { headers });
    assert.equal(detail.status, 200);
    const event = (detail.body as { data: { rollbackAvailable: boolean } }).data;
    assert.equal(event.rollbackAvailable, true);

    const account = await prisma.user.findUniqueOrThrow({
      where: { id: superAdmin.userId },
      select: { passwordHash: true },
    });
    await prisma.user.update({
      where: { id: superAdmin.userId },
      data: { passwordHash: await hashPassword('Password123!') },
    });
    try {
      const wrong = await request(app, 'POST', `/api/staff-audit/${row.id}/rollback`, {
        headers,
        body: { confirmation: 'not-the-password' },
      });
      assert.equal(wrong.status, 401);
      const still = await request(app, 'GET', `/api/sponsors/${sponsor.id}`, { headers });
      assert.equal((still.body as { data: { name: string } }).data.name, renamed);

      const rolled = await request(app, 'POST', `/api/staff-audit/${row.id}/rollback`, {
        headers,
        body: { confirmation: 'Password123!' },
      });
      assert.equal(rolled.status, 200);
      const restored = await request(app, 'GET', `/api/sponsors/${sponsor.id}`, { headers });
      assert.equal((restored.body as { data: { name: string } }).data.name, original);

      const again = await request(app, 'POST', `/api/staff-audit/${row.id}/rollback`, {
        headers,
        body: { confirmation: 'Password123!' },
      });
      assert.equal(again.status, 409);

      const rollbackLog = await request(
        app,
        'GET',
        `/api/staff-audit?action=audit.rollback&q=${encodeURIComponent(sponsor.id)}&limit=5`,
        { headers },
      );
      const rollbackRow = (
        rollbackLog.body as { data: { id: string; reversible: boolean; targetId: string | null }[] }
      ).data.find((item) => item.targetId === sponsor.id);
      assert.ok(rollbackRow);
      assert.equal(rollbackRow.reversible, true);
      const undoRollback = await request(
        app,
        'POST',
        `/api/staff-audit/${rollbackRow.id}/rollback`,
        {
          headers,
          body: { confirmation: 'Password123!' },
        },
      );
      assert.equal(undoRollback.status, 200);
      const renamedAgain = await request(app, 'GET', `/api/sponsors/${sponsor.id}`, { headers });
      assert.equal((renamedAgain.body as { data: { name: string } }).data.name, renamed);
      const rollbackLogAgain = await request(
        app,
        'GET',
        `/api/staff-audit?action=audit.rollback&q=${encodeURIComponent(sponsor.id)}&limit=5`,
        { headers },
      );
      const rollbackRowAgain = (
        rollbackLogAgain.body as { data: { id: string; targetId: string | null }[] }
      ).data.find((item) => item.targetId === sponsor.id && item.id !== rollbackRow.id);
      assert.ok(rollbackRowAgain);
      const redoRollback = await request(
        app,
        'POST',
        `/api/staff-audit/${rollbackRowAgain.id}/rollback`,
        {
          headers,
          body: { confirmation: 'Password123!' },
        },
      );
      assert.equal(redoRollback.status, 200);
      const backToOriginal = await request(app, 'GET', `/api/sponsors/${sponsor.id}`, { headers });
      assert.equal((backToOriginal.body as { data: { name: string } }).data.name, original);

      const created = await request(app, 'POST', '/api/sponsors', {
        headers,
        body: { name: 'Audit rollback sponsor', imageFileId: sponsor.imageFileId },
      });
      assert.equal(created.status, 201);
      const createdId = (created.body as { data: { id: string } }).data.id;
      const createdLog = await request(
        app,
        'GET',
        `/api/staff-audit?action=sponsor.create&q=${encodeURIComponent('Audit rollback sponsor')}&limit=5`,
        { headers },
      );
      const createdRow = (createdLog.body as { data: { id: string; reversible: boolean }[] })
        .data[0];
      assert.ok(createdRow);
      assert.equal(createdRow.reversible, true);
      const undoCreate = await request(app, 'POST', `/api/staff-audit/${createdRow.id}/rollback`, {
        headers,
        body: { confirmation: 'Password123!' },
      });
      assert.equal(undoCreate.status, 200);
      const gone = await request(app, 'GET', `/api/sponsors/${createdId}`, { headers });
      assert.equal(gone.status, 404);

      const disposable = await request(app, 'POST', '/api/sponsors', {
        headers,
        body: { name: 'Audit delete sponsor', imageFileId: sponsor.imageFileId },
      });
      assert.equal(disposable.status, 201);
      const disposableId = (disposable.body as { data: { id: string } }).data.id;
      const removed = await request(app, 'DELETE', `/api/sponsors/${disposableId}`, {
        headers,
        body: { password: 'Password123!' },
      });
      assert.equal(removed.status, 200);
      const deleteLog = await request(
        app,
        'GET',
        `/api/staff-audit?action=sponsor.delete&q=${encodeURIComponent(disposableId)}&limit=5`,
        { headers },
      );
      const deleteRow = (deleteLog.body as { data: { id: string; reversible: boolean }[] }).data[0];
      assert.ok(deleteRow);
      assert.equal(deleteRow.reversible, true);
      const undoDelete = await request(app, 'POST', `/api/staff-audit/${deleteRow.id}/rollback`, {
        headers,
        body: { confirmation: 'Password123!' },
      });
      assert.equal(undoDelete.status, 200);
      const revived = await request(app, 'GET', `/api/sponsors/${disposableId}`, { headers });
      assert.equal(revived.status, 200);
      assert.equal((revived.body as { data: { name: string } }).data.name, 'Audit delete sponsor');

      const raced = await request(app, 'PATCH', `/api/sponsors/${disposableId}`, {
        headers,
        body: { name: 'Audit race sponsor' },
      });
      assert.equal(raced.status, 200);
      const raceLog = await request(
        app,
        'GET',
        `/api/staff-audit?action=sponsor.update&q=${encodeURIComponent('Audit race sponsor')}&limit=5`,
        { headers },
      );
      const raceRow = (raceLog.body as { data: { id: string }[] }).data[0];
      assert.ok(raceRow);
      const [firstRace, secondRace] = await Promise.all([
        request(app, 'POST', `/api/staff-audit/${raceRow.id}/rollback`, {
          headers,
          body: { confirmation: 'Password123!' },
        }),
        request(app, 'POST', `/api/staff-audit/${raceRow.id}/rollback`, {
          headers,
          body: { confirmation: 'Password123!' },
        }),
      ]);
      assert.deepEqual([firstRace.status, secondRace.status].sort(), [200, 409]);
      const afterRace = await request(app, 'GET', `/api/sponsors/${disposableId}`, { headers });
      assert.equal(
        (afterRace.body as { data: { name: string } }).data.name,
        'Audit delete sponsor',
      );
      const cleanup = await request(app, 'DELETE', `/api/sponsors/${disposableId}`, {
        headers,
        body: { password: 'Password123!' },
      });
      assert.equal(cleanup.status, 200);

      const settings = await request(app, 'PATCH', '/api/settings/general', {
        headers,
        body: { values: { participantPageHelp: false } },
      });
      assert.equal(settings.status, 200);
      const settingsLog = await request(
        app,
        'GET',
        '/api/staff-audit?action=settings.update&limit=1',
        {
          headers,
        },
      );
      const settingsRow = (
        settingsLog.body as { data: { reversible: boolean; reason: string | null }[] }
      ).data[0];
      assert.equal(settingsRow?.reversible, false);
      assert.match(settingsRow?.reason ?? '', /several values/i);
      await request(app, 'PATCH', '/api/settings/general', {
        headers,
        body: { values: { participantPageHelp: true } },
      });

      const user = await prisma.user.findUnique({
        where: { email: 'superadmin@brainpulses.com' },
        select: { id: true },
      });
      const membership = await prisma.membership.findFirst({
        where: { userId: user!.id },
        select: { organizationId: true },
      });
      await recordStaffAudit({
        organizationId: membership!.organizationId,
        actorUserId: user!.id,
        action: 'user.password_reset',
        targetType: 'user',
        targetId: user!.id,
        summary: 'Reset a password',
        changes: { password: { before: 'old-secret', after: 'new-secret' } },
      });
      const secret = await prisma.staffAuditLog.findFirst({
        where: { action: 'user.password_reset', actorUserId: user!.id },
        orderBy: { createdAt: 'desc' },
      });
      const secretChanges = secret?.changes as { password?: { before: string; after: string } };
      assert.equal(secretChanges.password?.before, REDACTED);
      assert.equal(secret?.reversible, false);

      await assert.rejects(
        () =>
          prisma.staffAuditLog.update({ where: { id: secret!.id }, data: { summary: 'edited' } }),
        (err: unknown) => err instanceof Prisma.PrismaClientKnownRequestError,
      );
      await assert.rejects(
        () => prisma.staffAuditLog.delete({ where: { id: secret!.id } }),
        (err: unknown) =>
          err instanceof Prisma.PrismaClientUnknownRequestError || err instanceof Error,
      );

      const csv = await request(
        app,
        'GET',
        `/api/staff-audit/export?format=csv&q=${encodeURIComponent('superadmin@brainpulses.com')}&limit=5`,
        { headers },
      );
      assert.equal(csv.status, 200);
      assert.match(String(csv.body), /superadmin@brainpulses.com/);
      const json = await request(
        app,
        'GET',
        '/api/staff-audit/export?format=json&action=sponsor.update',
        {
          headers,
        },
      );
      assert.equal(json.status, 200);
      const xml = await request(
        app,
        'GET',
        '/api/staff-audit/export?format=xml&action=sponsor.update',
        {
          headers,
        },
      );
      assert.equal(xml.status, 200);
      assert.match(String(xml.body), /<auditLog>/);
      const html = await request(
        app,
        'GET',
        '/api/staff-audit/export?format=html&action=sponsor.update',
        {
          headers,
        },
      );
      assert.match(String(html.body), /<table>/);
      const md = await request(
        app,
        'GET',
        '/api/staff-audit/export?format=md&action=sponsor.update',
        {
          headers,
        },
      );
      assert.match(String(md.body), /\| When \|/);
      const xlsx = await request(
        app,
        'GET',
        '/api/staff-audit/export?format=xlsx&action=sponsor.update',
        {
          headers,
        },
      );
      assert.equal(xlsx.status, 200);
      const pdf = await request(
        app,
        'GET',
        '/api/staff-audit/export?format=pdf&action=sponsor.update',
        {
          headers,
        },
      );
      assert.equal(pdf.status, 200);
    } finally {
      staffAuditSwap = null;
      await prisma.user.update({
        where: { id: superAdmin.userId },
        data: { passwordHash: account.passwordHash },
      });
    }
  });
});
