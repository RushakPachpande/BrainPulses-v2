/** Pure shaping for staff audit rows: redaction, classification, and search text. */

export const EXPORT_CAP = 10_000;

export const REDACTED = '[redacted]';

const SECRET_KEY =
  /(password|passwd|secret|token|authorization|cookie|otp|api[-_]?key|credential)/i;

const OMIT_FROM_CHANGES = new Set(['id', 'createdAt', 'updatedAt', 'organizationId']);

export const AUDIT_TABLES = [
  'sponsors',
  'contests',
  'question_banks',
  'email_templates',
  'participants',
  'activities',
  'users',
  'memberships',
  'registrations',
  'settings',
  'email_accounts',
  'contest_registration_forms',
  'reattempt_grants',
] as const;

export type AuditTable = (typeof AUDIT_TABLES)[number];

export type SnapshotOp = 'update' | 'create' | 'delete';

export type StaffSnapshot = {
  op: SnapshotOp;
  table: AuditTable;
  id: string;
  before: Record<string, unknown> | null;
  after: Record<string, unknown> | null;
};

export type FieldChange = { before: unknown; after: unknown };

const IRREVERSIBLE: Record<string, string> = {
  'user.password_change': 'Password changes are not reversible.',
  'user.password_reset': 'Password changes are not reversible.',
  'user.login': 'Sign-in does not change a restorable record.',
  'user.logout': 'Sign-out does not change a restorable record.',
  'user.login_failed': 'A failed sign-in does not change a restorable record.',
  'email_account.connect': 'Mailbox connection stores credentials and is not reversible.',
  'bank.import': 'Imports change many rows and are not reversible.',
  'activity.import_questions': 'Imports change many rows and are not reversible.',
  'participant.import': 'Imports change many rows and are not reversible.',
  'participant.bulk_deactivate': 'Bulk updates are not reversible.',
  'participant.bulk_activate': 'Bulk updates are not reversible.',
  'question.bulk_delete': 'Bulk deletes are not reversible.',
  'question.create': 'Creating a question also writes its version and options.',
  'question.update': 'Editing a question also writes a version and options.',
  'question.delete': 'Deleting a question also removes its versions and options.',
  'quiz.results_publish': 'Publishing results updates many rows and is not reversible.',
  'quiz.results_unpublish': 'Unpublishing results updates many rows and is not reversible.',
  'assessment.round_results_publish': 'Publishing results updates many rows and is not reversible.',
  'assessment.round_results_unpublish':
    'Unpublishing results updates many rows and is not reversible.',
  'result.publish': 'Publishing a result can update related rows and is not reversible.',
  'result.regrade': 'Regrading also stores a revision and is not reversible.',
  'contest_form.give_quiz': 'Giving quizzes updates many registrations and is not reversible.',
  'bank.export': 'Exports do not change stored records.',
  'registration.export': 'Exports do not change stored records.',
  'activity.create': 'Creating an activity also creates its rounds or question bank.',
  'activity.update': 'Updating an activity can also change its rounds and banks.',
  'activity.archive': 'Archiving an activity also settles open attempts.',
  'activity.delete': 'Deleting an activity also removes rounds, attempts, and results.',
  'activity.round_delete': 'Deleting a round also removes its questions and attempts.',
  'user.delete': 'Deleting a user also removes memberships and related access.',
  'user.invite': 'Inviting a user creates both an account and a membership.',
  'contest_form.delete': 'Deleting a registration form also removes its submissions.',
  'attempt.delete': 'Deleting an attempt also removes answers and results.',
  'attempt.disqualify': 'Disqualification can update several attempt rows.',
  'settings.update': 'Settings can update several values and the organization name together.',
  'registration.assign': 'Assigning participants can write many registration rows.',
  'audit.rollback_denied': 'A denied rollback is not reversible.',
  'audit.rollback_refused': 'A refused rollback is not reversible.',
};

const LATER_ACTION_IGNORED = new Set(['audit.rollback_denied', 'audit.rollback_refused']);

export function ignoresLaterAction(action: string) {
  return LATER_ACTION_IGNORED.has(action);
}

export function normalizeAuditValue(value: unknown): unknown {
  if (value === undefined) return null;
  if (value instanceof Date) return value.toISOString();
  if (typeof value === 'bigint') return value.toString();
  if (Array.isArray(value)) return value.map((item) => normalizeAuditValue(item));
  if (value && typeof value === 'object') {
    if (isDecimal(value)) return value.toString();
    const record = value as Record<string, unknown>;
    const out: Record<string, unknown> = {};
    for (const key of Object.keys(record).sort()) {
      out[key] = normalizeAuditValue(record[key]);
    }
    return out;
  }
  return value;
}

function isDecimal(value: unknown): boolean {
  return (
    Boolean(value) &&
    typeof value === 'object' &&
    (value as { constructor?: { name?: string } }).constructor?.name === 'Decimal'
  );
}

export function isSecretKey(key: string) {
  return SECRET_KEY.test(key);
}

export function redactDeep(value: unknown, key = ''): { value: unknown; redacted: boolean } {
  if (key && isSecretKey(key)) {
    return { value: value === null || value === undefined ? null : REDACTED, redacted: true };
  }
  if (Array.isArray(value)) {
    let redacted = false;
    const next = value.map((item) => {
      const child = redactDeep(item);
      redacted = redacted || child.redacted;
      return child.value;
    });
    return { value: next, redacted };
  }
  if (value && typeof value === 'object' && !(value instanceof Date)) {
    let redacted = false;
    const out: Record<string, unknown> = {};
    for (const childKey of Object.keys(value as Record<string, unknown>)) {
      const child = redactDeep((value as Record<string, unknown>)[childKey], childKey);
      redacted = redacted || child.redacted;
      out[childKey] = child.value;
    }
    return { value: out, redacted };
  }
  return { value, redacted: false };
}

export function pickPlain(
  source: object | null | undefined,
  keys: string[],
): Record<string, unknown> | null {
  if (!source) return null;
  const record = source as Record<string, unknown>;
  const out: Record<string, unknown> = {};
  for (const key of keys) out[key] = normalizeAuditValue(record[key]);
  return out;
}

export function changedFields(
  before: Record<string, unknown> | null,
  after: Record<string, unknown> | null,
): Record<string, FieldChange> {
  const keys = new Set([...Object.keys(before ?? {}), ...Object.keys(after ?? {})]);
  const changes: Record<string, FieldChange> = {};
  for (const key of keys) {
    if (OMIT_FROM_CHANGES.has(key)) continue;
    const left = normalizeAuditValue(before?.[key]);
    const right = normalizeAuditValue(after?.[key]);
    if (stable(left) === stable(right)) continue;
    changes[key] = { before: left, after: right };
  }
  return changes;
}

export function stable(value: unknown) {
  return JSON.stringify(normalizeAuditValue(value));
}

export type ClassifiedAudit = {
  changes: Record<string, FieldChange>;
  snapshot: StaffSnapshot | null;
  reversible: boolean;
  reason: string | null;
  searchText: string;
};

export function classifyStaffAudit(input: {
  action: string;
  targetType: string;
  targetId?: string | null;
  summary: string;
  actorName: string;
  actorEmail: string;
  changes?: Record<string, FieldChange>;
  snapshot?: StaffSnapshot | null;
}): ClassifiedAudit {
  const rawChanges = input.changes ?? {};
  const changes: Record<string, FieldChange> = {};
  let secretChanged = false;
  for (const [field, pair] of Object.entries(rawChanges)) {
    const before = redactDeep(normalizeAuditValue(pair.before), field);
    const after = redactDeep(normalizeAuditValue(pair.after), field);
    if ((before.redacted || after.redacted) && stable(pair.before) !== stable(pair.after)) {
      secretChanged = true;
    }
    changes[field] = {
      before: before.value as FieldChange['before'],
      after: after.value as FieldChange['after'],
    };
  }

  let snapshot = input.snapshot ?? null;
  if (snapshot) {
    const before = snapshot.before
      ? redactDeep(normalizeAuditValue(snapshot.before))
      : { value: null, redacted: false };
    const after = snapshot.after
      ? redactDeep(normalizeAuditValue(snapshot.after))
      : { value: null, redacted: false };
    if ((before.redacted || after.redacted) && stable(snapshot.before) !== stable(snapshot.after)) {
      secretChanged = true;
    }
    snapshot = {
      ...snapshot,
      before: (before.value as Record<string, unknown> | null) ?? null,
      after: (after.value as Record<string, unknown> | null) ?? null,
    };
  }

  const listed = IRREVERSIBLE[input.action];
  let reversible = false;
  let reason: string | null = listed ?? null;
  if (!listed && secretChanged) {
    reason = 'This change includes a secret, so it cannot be rolled back.';
  } else if (
    !listed &&
    snapshot &&
    (snapshot.op === 'update' || snapshot.op === 'create' || snapshot.op === 'delete')
  ) {
    reversible = true;
    reason = null;
  } else if (!listed) {
    reason = 'This action does not include a single-row snapshot that can be restored.';
  }

  const searchText = [
    input.actorName,
    input.actorEmail,
    input.action,
    input.targetType,
    input.targetId ?? '',
    input.summary,
    ...Object.keys(changes),
    ...Object.values(changes).flatMap((pair) => [
      displayValue(pair.before),
      displayValue(pair.after),
    ]),
  ]
    .join(' ')
    .toLowerCase();

  return { changes, snapshot, reversible, reason, searchText };
}

export function displayValue(value: unknown): string {
  if (value === null || value === undefined) return '';
  if (typeof value === 'string') return value;
  return JSON.stringify(normalizeAuditValue(value));
}

export function capExportRows<T>(rows: T[], cap = EXPORT_CAP) {
  if (rows.length > cap) return { rows: rows.slice(0, cap), capped: true };
  return { rows, capped: false };
}

export function valuesMatch(
  current: Record<string, unknown> | null,
  expected: Record<string, unknown> | null,
) {
  if (!expected) return current === null;
  if (!current) return false;
  for (const key of Object.keys(expected)) {
    if (stable(current[key]) !== stable(expected[key])) return false;
  }
  return true;
}
