import { Prisma } from '#prisma';
import { prisma } from './prisma.js';
import { findLaterStaffAction, recordStaffAudit } from './staff-audit.js';
import {
  AUDIT_TABLES,
  changedFields,
  stable,
  valuesMatch,
  type AuditTable,
  type StaffSnapshot,
} from './staff-audit-core.js';

/** Extended Prisma client used inside `$transaction` callbacks. */
type Tx = Parameters<Parameters<typeof prisma.$transaction>[0]>[0];

const MISMATCH = 'The record no longer matches the saved snapshot.';
const LATER = 'A later change already touched this record.';
const CHILDREN = 'Rows were added under this record after it was created.';
const PARENT = 'A related record needed to restore this row no longer exists.';
const UNIQUE = 'A unique value from this row is already in use.';

export function parseSnapshot(value: unknown): StaffSnapshot | null {
  if (!value || typeof value !== 'object') return null;
  const row = value as StaffSnapshot;
  if (row.op !== 'update' && row.op !== 'create' && row.op !== 'delete') return null;
  if (!AUDIT_TABLES.includes(row.table)) return null;
  if (typeof row.id !== 'string') return null;
  return row;
}

async function lockTable(tx: Tx, table: AuditTable, id: string) {
  switch (table) {
    case 'sponsors':
      await tx.$queryRaw`SELECT id FROM "sponsors" WHERE id = ${id}::uuid FOR UPDATE`;
      return;
    case 'contests':
      await tx.$queryRaw`SELECT id FROM "contests" WHERE id = ${id}::uuid FOR UPDATE`;
      return;
    case 'question_banks':
      await tx.$queryRaw`SELECT id FROM "question_banks" WHERE id = ${id}::uuid FOR UPDATE`;
      return;
    case 'email_templates':
      await tx.$queryRaw`SELECT id FROM "email_templates" WHERE id = ${id}::uuid FOR UPDATE`;
      return;
    case 'participants':
      await tx.$queryRaw`SELECT id FROM "participants" WHERE id = ${id}::uuid FOR UPDATE`;
      return;
    case 'activities':
      await tx.$queryRaw`SELECT id FROM "activities" WHERE id = ${id}::uuid FOR UPDATE`;
      return;
    case 'users':
      await tx.$queryRaw`SELECT id FROM "users" WHERE id = ${id}::uuid FOR UPDATE`;
      return;
    case 'memberships':
      await tx.$queryRaw`SELECT id FROM "memberships" WHERE id = ${id}::uuid FOR UPDATE`;
      return;
    case 'registrations':
      await tx.$queryRaw`SELECT id FROM "registrations" WHERE id = ${id}::uuid FOR UPDATE`;
      return;
    case 'settings':
      await tx.$queryRaw`SELECT id FROM "settings" WHERE id = ${id}::uuid FOR UPDATE`;
      return;
    case 'email_accounts':
      await tx.$queryRaw`SELECT id FROM "email_accounts" WHERE id = ${id}::uuid FOR UPDATE`;
      return;
    case 'contest_registration_forms':
      await tx.$queryRaw`SELECT id FROM "contest_registration_forms" WHERE id = ${id}::uuid FOR UPDATE`;
      return;
    case 'reattempt_grants':
      await tx.$queryRaw`SELECT id FROM "reattempt_grants" WHERE id = ${id}::uuid FOR UPDATE`;
      return;
    default:
      throw new Error('Unsupported audit table.');
  }
}

async function readRow(tx: Tx, table: AuditTable, id: string) {
  switch (table) {
    case 'sponsors':
      return tx.sponsor.findUnique({ where: { id } });
    case 'contests':
      return tx.contest.findUnique({ where: { id } });
    case 'question_banks':
      return tx.questionBank.findUnique({ where: { id } });
    case 'email_templates':
      return tx.emailTemplate.findUnique({ where: { id } });
    case 'participants':
      return tx.participant.findUnique({ where: { id } });
    case 'activities':
      return tx.activity.findUnique({ where: { id } });
    case 'users':
      return tx.user.findUnique({ where: { id } });
    case 'memberships':
      return tx.membership.findUnique({ where: { id } });
    case 'registrations':
      return tx.registration.findUnique({ where: { id } });
    case 'settings':
      return tx.setting.findUnique({ where: { id } });
    case 'email_accounts':
      return tx.emailAccount.findUnique({ where: { id } });
    case 'contest_registration_forms':
      return tx.contestRegistrationForm.findUnique({ where: { id } });
    case 'reattempt_grants':
      return tx.reattemptGrant.findUnique({ where: { id } });
    default:
      return null;
  }
}

async function childCount(tx: Tx, table: AuditTable, id: string) {
  switch (table) {
    case 'sponsors': {
      const [contests, activities, forms] = await Promise.all([
        tx.contest.count({ where: { sponsorId: id } }),
        tx.activity.count({ where: { sponsorId: id } }),
        tx.contestRegistrationForm.count({ where: { sponsorId: id } }),
      ]);
      return contests + activities + forms;
    }
    case 'contests': {
      const [activities, forms] = await Promise.all([
        tx.activity.count({ where: { contestId: id } }),
        tx.contestRegistrationForm.count({ where: { contestId: id } }),
      ]);
      return activities + forms;
    }
    case 'participants': {
      const [registrations, attempts, results, submissions] = await Promise.all([
        tx.registration.count({ where: { participantId: id } }),
        tx.attempt.count({ where: { participantId: id } }),
        tx.result.count({ where: { participantId: id } }),
        tx.contestFormSubmission.count({ where: { participantId: id } }),
      ]);
      return registrations + attempts + results + submissions;
    }
    case 'question_banks':
      return tx.question.count({ where: { bankId: id } });
    case 'activities': {
      const [rounds, registrations, attempts] = await Promise.all([
        tx.activityRound.count({ where: { activityId: id } }),
        tx.registration.count({ where: { activityId: id } }),
        tx.attempt.count({ where: { activityId: id } }),
      ]);
      return rounds + registrations + attempts;
    }
    case 'users':
      return tx.membership.count({ where: { userId: id } });
    case 'email_accounts': {
      const [logs, forms] = await Promise.all([
        tx.contestEmailLog.count({ where: { accountId: id } }),
        tx.contestRegistrationForm.count({ where: { emailAccountId: id } }),
      ]);
      return logs + forms;
    }
    case 'contest_registration_forms':
      return tx.contestFormSubmission.count({ where: { formId: id } });
    default:
      return 0;
  }
}

async function parentsExist(tx: Tx, table: AuditTable, row: Record<string, unknown>) {
  const orgId = stringField(row, 'organizationId');
  if (orgId) {
    const org = await tx.organization.findUnique({ where: { id: orgId }, select: { id: true } });
    if (!org) return false;
  }
  if (table === 'sponsors' || table === 'contests' || table === 'activities') {
    const fileId = stringField(row, 'imageFileId');
    if (fileId) {
      const file = await tx.fileObject.findUnique({ where: { id: fileId }, select: { id: true } });
      if (!file) return false;
    }
  }
  if (table === 'contests' || table === 'activities') {
    const sponsorId = stringField(row, 'sponsorId');
    if (sponsorId) {
      const sponsor = await tx.sponsor.findUnique({
        where: { id: sponsorId },
        select: { id: true },
      });
      if (!sponsor) return false;
    }
  }
  if (table === 'activities' || table === 'contest_registration_forms') {
    const contestId = stringField(row, 'contestId');
    if (contestId) {
      const contest = await tx.contest.findUnique({
        where: { id: contestId },
        select: { id: true },
      });
      if (!contest) return false;
    }
  }
  if (table === 'memberships' || table === 'reattempt_grants') {
    const userId = stringField(row, table === 'memberships' ? 'userId' : 'grantedByUserId');
    if (userId) {
      const user = await tx.user.findUnique({ where: { id: userId }, select: { id: true } });
      if (!user) return false;
    }
  }
  if (table === 'registrations' || table === 'reattempt_grants') {
    const participantId = stringField(row, 'participantId');
    const activityId = stringField(row, 'activityId');
    if (participantId) {
      const person = await tx.participant.findUnique({
        where: { id: participantId },
        select: { id: true },
      });
      if (!person) return false;
    }
    if (activityId) {
      const activity = await tx.activity.findUnique({
        where: { id: activityId },
        select: { id: true },
      });
      if (!activity) return false;
    }
  }
  if (table === 'question_banks') {
    return true;
  }
  return true;
}

function stringField(row: Record<string, unknown>, key: string) {
  const value = row[key];
  return typeof value === 'string' && value.length > 0 ? value : null;
}

function writable(row: Record<string, unknown>, op: 'update' | 'create') {
  const skip = new Set(op === 'update' ? ['id', 'createdAt', 'updatedAt'] : ['updatedAt']);
  const data: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(row)) {
    if (skip.has(key) || value === '[redacted]') continue;
    data[key] = value;
  }
  return data;
}

async function writeRow(
  tx: Tx,
  table: AuditTable,
  id: string,
  data: Record<string, unknown>,
  op: 'update' | 'create',
) {
  const payload = writable(data, op);
  const updateData = payload as never;
  const createData = { ...payload, id } as never;
  switch (table) {
    case 'sponsors':
      if (op === 'update') await tx.sponsor.update({ where: { id }, data: updateData });
      else await tx.sponsor.create({ data: createData });
      return;
    case 'contests':
      if (op === 'update') await tx.contest.update({ where: { id }, data: updateData });
      else await tx.contest.create({ data: createData });
      return;
    case 'question_banks':
      if (op === 'update') await tx.questionBank.update({ where: { id }, data: updateData });
      else await tx.questionBank.create({ data: createData });
      return;
    case 'email_templates':
      if (op === 'update') await tx.emailTemplate.update({ where: { id }, data: updateData });
      else await tx.emailTemplate.create({ data: createData });
      return;
    case 'participants':
      if (op === 'update') await tx.participant.update({ where: { id }, data: updateData });
      else await tx.participant.create({ data: createData });
      return;
    case 'activities':
      if (op === 'update') await tx.activity.update({ where: { id }, data: updateData });
      else await tx.activity.create({ data: createData });
      return;
    case 'users':
      if (op === 'update') await tx.user.update({ where: { id }, data: updateData });
      else await tx.user.create({ data: createData });
      return;
    case 'memberships':
      if (op === 'update') await tx.membership.update({ where: { id }, data: updateData });
      else await tx.membership.create({ data: createData });
      return;
    case 'registrations':
      if (op === 'update') await tx.registration.update({ where: { id }, data: updateData });
      else await tx.registration.create({ data: createData });
      return;
    case 'settings':
      if (op === 'update') await tx.setting.update({ where: { id }, data: updateData });
      else await tx.setting.create({ data: createData });
      return;
    case 'email_accounts':
      if (op === 'update') await tx.emailAccount.update({ where: { id }, data: updateData });
      else await tx.emailAccount.create({ data: createData });
      return;
    case 'contest_registration_forms':
      if (op === 'update')
        await tx.contestRegistrationForm.update({ where: { id }, data: updateData });
      else await tx.contestRegistrationForm.create({ data: createData });
      return;
    case 'reattempt_grants':
      if (op === 'update') await tx.reattemptGrant.update({ where: { id }, data: updateData });
      else await tx.reattemptGrant.create({ data: createData });
      return;
    default:
      throw new Error('Unsupported audit table.');
  }
}

async function removeRow(tx: Tx, table: AuditTable, id: string) {
  switch (table) {
    case 'sponsors':
      await tx.sponsor.delete({ where: { id } });
      return;
    case 'contests':
      await tx.contest.delete({ where: { id } });
      return;
    case 'question_banks':
      await tx.questionBank.delete({ where: { id } });
      return;
    case 'email_templates':
      await tx.emailTemplate.delete({ where: { id } });
      return;
    case 'participants':
      await tx.participant.delete({ where: { id } });
      return;
    case 'activities':
      await tx.activity.delete({ where: { id } });
      return;
    case 'users':
      await tx.user.delete({ where: { id } });
      return;
    case 'memberships':
      await tx.membership.delete({ where: { id } });
      return;
    case 'registrations':
      await tx.registration.delete({ where: { id } });
      return;
    case 'settings':
      await tx.setting.delete({ where: { id } });
      return;
    case 'email_accounts':
      await tx.emailAccount.delete({ where: { id } });
      return;
    case 'contest_registration_forms':
      await tx.contestRegistrationForm.delete({ where: { id } });
      return;
    case 'reattempt_grants':
      await tx.reattemptGrant.delete({ where: { id } });
      return;
    default:
      throw new Error('Unsupported audit table.');
  }
}

function asRecord(row: unknown): Record<string, unknown> | null {
  if (!row || typeof row !== 'object') return null;
  return row as Record<string, unknown>;
}

export async function rollbackBlockReason(input: {
  organizationId: string;
  id: string;
  action: string;
  targetType: string;
  targetId: string | null;
  createdAt: Date;
  reversible: boolean;
  reason: string | null;
  snapshot: unknown;
}) {
  if (!input.reversible) return input.reason ?? 'This action cannot be rolled back.';
  const snapshot = parseSnapshot(input.snapshot);
  if (!snapshot) return 'This action does not include a snapshot that can be restored.';
  const later = await findLaterStaffAction({
    organizationId: input.organizationId,
    targetType: input.targetType,
    targetId: input.targetId,
    createdAt: input.createdAt,
    excludeId: input.id,
  });
  if (later) return LATER;
  const current = asRecord(await readRow(prisma, snapshot.table, snapshot.id));
  if (snapshot.op === 'delete') {
    if (current) return MISMATCH;
    return null;
  }
  const expected = snapshot.op === 'create' ? snapshot.after : snapshot.after;
  if (!valuesMatch(current, expected)) return MISMATCH;
  if (snapshot.op === 'create' && (await childCount(prisma, snapshot.table, snapshot.id)) > 0) {
    return CHILDREN;
  }
  return null;
}

type AuditRow = {
  id: string;
  organizationId: string;
  action: string;
  targetType: string;
  targetId: string | null;
  summary: string;
  createdAt: Date;
  reversible: boolean;
  reason: string | null;
  snapshot: unknown;
};

export async function applyStaffRollback(
  row: AuditRow,
  actor: { userId: string },
): Promise<{ applied: true } | { applied: false; reason: string }> {
  const block = await rollbackBlockReason(row);
  if (block) {
    await recordStaffAudit({
      organizationId: row.organizationId,
      actorUserId: actor.userId,
      action: 'audit.rollback_refused',
      targetType: row.targetType,
      targetId: row.targetId,
      summary: `Rollback refused for ${row.summary}`,
      changes: { reason: { before: null, after: block } },
    });
    return { applied: false, reason: block };
  }

  const snapshot = parseSnapshot(row.snapshot);
  if (!snapshot) return { applied: false, reason: MISMATCH };

  try {
    const restored = await prisma.$transaction(async (tx) => {
      await lockTable(tx, snapshot.table, snapshot.id);
      const current = asRecord(await readRow(tx, snapshot.table, snapshot.id));
      if (snapshot.op === 'delete') {
        if (current) throw new Error(MISMATCH);
        if (!snapshot.before) throw new Error(MISMATCH);
        if (!(await parentsExist(tx, snapshot.table, snapshot.before))) throw new Error(PARENT);
        await writeRow(tx, snapshot.table, snapshot.id, snapshot.before, 'create');
        return { before: null, after: snapshot.before };
      }
      if (!valuesMatch(current, snapshot.after)) throw new Error(MISMATCH);
      if (snapshot.op === 'create') {
        if ((await childCount(tx, snapshot.table, snapshot.id)) > 0) throw new Error(CHILDREN);
        await removeRow(tx, snapshot.table, snapshot.id);
        return { before: snapshot.after, after: null };
      }
      if (!snapshot.before) throw new Error(MISMATCH);
      await writeRow(tx, snapshot.table, snapshot.id, snapshot.before, 'update');
      const next = asRecord(await readRow(tx, snapshot.table, snapshot.id));
      return { before: snapshot.after, after: next };
    });

    await recordStaffAudit({
      organizationId: row.organizationId,
      actorUserId: actor.userId,
      action: 'audit.rollback',
      targetType: row.targetType,
      targetId: row.targetId ?? snapshot.id,
      summary: `Rolled back ${row.summary}`,
      ...staffInverse(snapshot, restored.before, restored.after),
    });
    return { applied: true };
  } catch (err) {
    const reason = rollbackErrorReason(err);
    await recordStaffAudit({
      organizationId: row.organizationId,
      actorUserId: actor.userId,
      action: 'audit.rollback_refused',
      targetType: row.targetType,
      targetId: row.targetId,
      summary: `Rollback refused for ${row.summary}`,
      changes: { reason: { before: null, after: reason } },
    });
    return { applied: false, reason };
  }
}

function staffInverse(
  snapshot: StaffSnapshot,
  before: Record<string, unknown> | null,
  after: Record<string, unknown> | null,
) {
  const keys = Object.keys(snapshot.after ?? snapshot.before ?? {});
  const beforePlain = before ? pickKeys(before, keys) : null;
  const afterPlain = after ? pickKeys(after, keys) : null;
  const op: StaffSnapshot['op'] =
    snapshot.op === 'create' ? 'delete' : snapshot.op === 'delete' ? 'create' : 'update';
  const snapshotNext: StaffSnapshot = {
    op,
    table: snapshot.table,
    id: snapshot.id,
    before: beforePlain,
    after: afterPlain,
  };
  return {
    changes: changedFields(beforePlain, afterPlain),
    snapshot: snapshotNext,
  };
}

function pickKeys(source: Record<string, unknown>, keys: string[]) {
  const out: Record<string, unknown> = {};
  for (const key of keys) {
    if (key in source) out[key] = source[key];
  }
  return out;
}

function rollbackErrorReason(err: unknown) {
  if (err instanceof Prisma.PrismaClientKnownRequestError) {
    if (err.code === 'P2002') return UNIQUE;
    if (err.code === 'P2003') return PARENT;
  }
  if (err instanceof Error && err.message) {
    if (
      err.message === MISMATCH ||
      err.message === CHILDREN ||
      err.message === PARENT ||
      err.message === UNIQUE ||
      err.message === LATER
    ) {
      return err.message;
    }
  }
  return 'Rollback could not be applied.';
}

export function sameSnapshot(left: unknown, right: unknown) {
  return stable(left) === stable(right);
}
