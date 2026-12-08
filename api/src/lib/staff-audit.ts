import type { Prisma } from '#prisma';
import { prisma } from './prisma.js';
import {
  changedFields,
  classifyStaffAudit,
  pickPlain,
  type AuditTable,
  type FieldChange,
  type SnapshotOp,
  type StaffSnapshot,
} from './staff-audit-core.js';

export type StaffAuditDraft = {
  organizationId: string;
  actorUserId: string;
  action: string;
  targetType: string;
  targetId?: string | null;
  summary: string;
  changes?: Record<string, FieldChange>;
  snapshot?: StaffSnapshot | null;
};

const actorSelect = { name: true, email: true } as const;

/** Writes one append-only row after the business change has committed. Never throws. */
export async function recordStaffAudit(draft: StaffAuditDraft): Promise<void> {
  try {
    const [user, membership] = await Promise.all([
      prisma.user.findUnique({ where: { id: draft.actorUserId }, select: actorSelect }),
      prisma.membership.findFirst({
        where: { organizationId: draft.organizationId, userId: draft.actorUserId },
        select: { role: true },
      }),
    ]);
    const actorName = user?.name ?? 'Unknown user';
    const actorEmail = user?.email ?? '';
    const actorRole = membership?.role ?? 'admin';
    const classified = classifyStaffAudit({
      action: draft.action,
      targetType: draft.targetType,
      targetId: draft.targetId,
      summary: draft.summary,
      actorName,
      actorEmail,
      changes: draft.changes,
      snapshot: draft.snapshot,
    });
    await prisma.staffAuditLog.create({
      data: {
        organizationId: draft.organizationId,
        actorUserId: draft.actorUserId,
        actorName,
        actorEmail,
        actorRole,
        action: draft.action,
        targetType: draft.targetType,
        targetId: draft.targetId ?? null,
        summary: draft.summary,
        changes: classified.changes as Prisma.InputJsonValue,
        snapshot: (classified.snapshot ?? undefined) as Prisma.InputJsonValue | undefined,
        reversible: classified.reversible,
        reason: classified.reason,
        searchText: classified.searchText,
      },
    });
  } catch (err) {
    console.error('[staff-audit] insert failed', err instanceof Error ? err.message : err);
  }
}

export function staffSnapshot(input: {
  table: AuditTable;
  op: SnapshotOp;
  id: string;
  before: object | null;
  after: object | null;
  keys: string[];
}): { changes: Record<string, FieldChange>; snapshot: StaffSnapshot } {
  const before = pickPlain(input.before, input.keys);
  const after = pickPlain(input.after, input.keys);
  return {
    changes: changedFields(before, after),
    snapshot: { op: input.op, table: input.table, id: input.id, before, after },
  };
}

export type StaffAuditFilters = {
  q?: string;
  actorUserId?: string;
  action?: string;
  targetType?: string;
  reversible?: 'true' | 'false';
  from?: string;
  to?: string;
};

function auditBound(value: string, end: boolean) {
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    return new Date(`${value}T${end ? '23:59:59.999' : '00:00:00.000'}Z`);
  }
  return new Date(value);
}

export function staffAuditWhere(
  organizationId: string,
  filters: StaffAuditFilters,
): Prisma.StaffAuditLogWhereInput {
  const createdAt =
    filters.from || filters.to
      ? {
          ...(filters.from ? { gte: auditBound(filters.from, false) } : {}),
          ...(filters.to ? { lte: auditBound(filters.to, true) } : {}),
        }
      : undefined;
  return {
    organizationId,
    ...(filters.q ? { searchText: { contains: filters.q.trim().toLowerCase() } } : {}),
    ...(filters.actorUserId ? { actorUserId: filters.actorUserId } : {}),
    ...(filters.action ? { action: filters.action } : {}),
    ...(filters.targetType ? { targetType: filters.targetType } : {}),
    ...(filters.reversible === 'true' ? { reversible: true } : {}),
    ...(filters.reversible === 'false' ? { reversible: false } : {}),
    ...(createdAt ? { createdAt } : {}),
  };
}

export function mapStaffAuditRow(row: {
  id: string;
  actorUserId: string;
  actorName: string;
  actorEmail: string;
  actorRole: string;
  action: string;
  targetType: string;
  targetId: string | null;
  summary: string;
  changes: Prisma.JsonValue;
  snapshot: Prisma.JsonValue | null;
  reversible: boolean;
  reason: string | null;
  createdAt: Date;
}) {
  return {
    id: row.id,
    actorUserId: row.actorUserId,
    actorName: row.actorName,
    actorEmail: row.actorEmail,
    actorRole: row.actorRole,
    action: row.action,
    targetType: row.targetType,
    targetId: row.targetId,
    summary: row.summary,
    changes: row.changes ?? {},
    snapshot: row.snapshot,
    reversible: row.reversible,
    reason: row.reason,
    createdAt: row.createdAt,
  };
}

function ignoredLaterActions() {
  return ['audit.rollback_denied', 'audit.rollback_refused'] as const;
}

export async function findLaterStaffAction(input: {
  organizationId: string;
  targetType: string;
  targetId: string | null;
  createdAt: Date;
  excludeId: string;
}) {
  if (!input.targetId) return null;
  return prisma.staffAuditLog.findFirst({
    where: {
      organizationId: input.organizationId,
      targetType: input.targetType,
      targetId: input.targetId,
      createdAt: { gt: input.createdAt },
      id: { not: input.excludeId },
      action: { notIn: [...ignoredLaterActions()] },
    },
    select: { id: true, action: true },
  });
}
