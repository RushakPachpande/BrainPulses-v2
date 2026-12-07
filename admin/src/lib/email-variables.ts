import {
  formActivityIds,
  isContentType,
  type AssignmentMode,
  type AssignmentRule,
  type FormField,
} from '@/lib/contest-form';

export type ActivityKind = 'quiz' | 'assessment';

export type ActivityRef = {
  id: string;
  kind?: ActivityKind;
  name?: string;
  imageFileId?: string | null;
};

/** Tokens every template may use. Contact fields are not in this list. */
const ALWAYS_GLOBALS: { key: string; label: string }[] = [
  { key: 'login_link', label: 'Login link' },
  { key: 'contest_name', label: 'Contest name' },
  { key: 'sponsor_name', label: 'Sponsor name' },
  { key: 'sponsor_image', label: 'Sponsor image' },
  { key: 'contest_image', label: 'Contest image' },
];

const QUIZ_GLOBALS: { key: string; label: string }[] = [
  { key: 'quiz_names', label: 'Quiz name' },
  { key: 'quiz_image', label: 'Quiz image' },
];

const ASSESSMENT_GLOBALS: { key: string; label: string }[] = [
  { key: 'assessment_names', label: 'Assessment name' },
  { key: 'assessment_image', label: 'Assessment image' },
];

/** Saved templates may still use these. They are filled, but not offered in the menu. */
export const LEGACY_VARIABLE_KEYS = [
  'name',
  'first_name',
  'last_name',
  'email',
  'mobile',
  'quiz_link',
  'form_name',
] as const;

const MENU_AND_LEGACY = [
  ...ALWAYS_GLOBALS.map((item) => item.key),
  ...QUIZ_GLOBALS.map((item) => item.key),
  ...ASSESSMENT_GLOBALS.map((item) => item.key),
  'registration_id',
  ...LEGACY_VARIABLE_KEYS,
];

export const SYSTEM_VARIABLE_KEYS = new Set(MENU_AND_LEGACY);

const PLACEHOLDER_RE = /\{\{([a-z0-9_]+)\}\}|\{([a-z0-9_]+)\}/g;

export function tokenMarkup(key: string) {
  return `{{${key}}}`;
}

export function extractVariables(html: string): string[] {
  const found = new Set<string>();
  for (const match of html.matchAll(PLACEHOLDER_RE)) {
    const key = match[1] ?? match[2];
    if (key) found.add(key);
  }
  return [...found];
}

export function formFieldVariables(
  fields: FormField[],
  reserved: ReadonlySet<string> = new Set(),
): { key: string; label: string }[] {
  return fields
    .filter((field) => !field.deleted && !isContentType(field.type) && !reserved.has(field.key))
    .map((field) => ({ key: field.key, label: field.label || field.key }));
}

/**
 * Kinds this form can assign. No form (the template library) shows both.
 * A form with nothing picked yet also shows both, so the author can still write the email.
 */
export function activityKindsForForm(
  input?: {
    assignmentMode: AssignmentMode;
    quizzes: ActivityRef[];
    rules: Pick<AssignmentRule, 'activityIds'>[];
    fallbackActivityIds: string[];
    catalog?: ActivityRef[];
  } | null,
): ActivityKind[] {
  if (!input) return ['quiz', 'assessment'];
  const ids = formActivityIds({
    assignmentMode: input.assignmentMode,
    quizzes: input.quizzes,
    rules: input.rules as AssignmentRule[],
    fallbackActivityIds: input.fallbackActivityIds,
  });
  const lookup = new Map<string, ActivityKind>();
  for (const activity of [...(input.catalog ?? []), ...input.quizzes]) {
    if (activity.kind === 'quiz' || activity.kind === 'assessment') {
      lookup.set(activity.id, activity.kind);
    }
  }
  const kinds = new Set<ActivityKind>();
  for (const id of ids) {
    const kind = lookup.get(id);
    if (kind) kinds.add(kind);
  }
  if (kinds.size === 0) return ['quiz', 'assessment'];
  return [...kinds];
}

export function variableGroupsForFields(fields: FormField[], activityKinds?: ActivityKind[]) {
  const kinds = activityKinds ?? ['quiz', 'assessment'];
  const globals = [
    ...ALWAYS_GLOBALS,
    ...(kinds.includes('quiz') ? QUIZ_GLOBALS : []),
    ...(kinds.includes('assessment') ? ASSESSMENT_GLOBALS : []),
  ];
  const reserved = new Set([...globals.map((item) => item.key), 'registration_id']);
  const formItems = formFieldVariables(fields, reserved);
  return [
    { id: 'global', label: 'Globals', items: globals },
    ...(formItems.length ? [{ id: 'form', label: 'This form', items: formItems }] : []),
    {
      id: 'registration',
      label: 'Registration',
      items: [{ key: 'registration_id', label: 'Registration ID' }],
    },
  ];
}

export function buildSampleTemplateHtml(
  fields: FormField[],
  contestName: string,
  activityKinds?: ActivityKind[],
): string {
  const groups = variableGroupsForFields(fields, activityKinds);
  const rows = groups
    .flatMap((group) =>
      group.items.map(
        (item) =>
          `      <tr>
        <td style="padding:8px 12px;border-bottom:1px solid #e5e7eb;color:#6b7280;">${escapeHtml(item.label)}</td>
        <td style="padding:8px 12px;border-bottom:1px solid #e5e7eb;font-family:ui-monospace,monospace;">${tokenMarkup(item.key)}</td>
      </tr>`,
      ),
    )
    .join('\n');
  const kinds = activityKinds ?? ['quiz', 'assessment'];
  const activityLine = [
    kinds.includes('quiz') ? `<p>Quiz: ${tokenMarkup('quiz_names')}</p>` : '',
    kinds.includes('assessment') ? `<p>Assessment: ${tokenMarkup('assessment_names')}</p>` : '',
  ].join('\n      ');

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <title>Registration email</title>
  <style>
    body { margin: 0; background: #f3f4f6; font-family: system-ui, -apple-system, Segoe UI, sans-serif; color: #111827; }
    .wrap { max-width: 560px; margin: 24px auto; background: #ffffff; border-radius: 12px; overflow: hidden; box-shadow: 0 1px 3px rgba(0,0,0,.08); }
    .hero { background: #1d4ed8; color: #fff; padding: 28px 32px; }
    .hero h1 { margin: 0 0 8px; font-size: 22px; }
    .body { padding: 28px 32px; }
    .footer { padding: 16px 32px 28px; color: #6b7280; font-size: 13px; }
    table { width: 100%; border-collapse: collapse; margin-top: 16px; }
    img { max-width: 160px; height: auto; }
  </style>
</head>
<body>
  <div class="wrap">
    <div class="hero">
      <h1>${escapeHtml(contestName || 'Your contest')}</h1>
      <p style="margin:0;opacity:.9;">${tokenMarkup('sponsor_image')}</p>
    </div>
    <div class="body">
      <p>You are registered for <strong>${tokenMarkup('contest_name')}</strong> (presented by ${tokenMarkup('sponsor_name')}).</p>
      <p>${tokenMarkup('contest_image')}</p>
      <p>Your Registration ID is <strong>${tokenMarkup('registration_id')}</strong>.</p>
      <p>
        <a href="${tokenMarkup('login_link')}" style="display:inline-block;background:#1d4ed8;color:#fff;text-decoration:none;padding:12px 18px;border-radius:8px;font-weight:600;">Log in</a>
      </p>
      ${activityLine}
      <h2 style="font-size:16px;margin:24px 0 0;">All variables in this sample</h2>
      <p style="color:#6b7280;font-size:13px;">Delete any you do not need. Keep the double braces.</p>
      <table>
        <thead>
          <tr>
            <th align="left" style="padding:8px 12px;border-bottom:2px solid #e5e7eb;">Label</th>
            <th align="left" style="padding:8px 12px;border-bottom:2px solid #e5e7eb;">Token</th>
          </tr>
        </thead>
        <tbody>
${rows}
        </tbody>
      </table>
    </div>
    <div class="footer">Sent for ${tokenMarkup('contest_name')}</div>
  </div>
</body>
</html>
`;
}

function escapeHtml(value: string) {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
}
