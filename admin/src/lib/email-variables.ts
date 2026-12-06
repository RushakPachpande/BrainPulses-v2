import { isContentType, type FormField } from '@/lib/contest-form';

/** Built-in tokens for registration emails. Inserted as {{token}}. */
export const SYSTEM_VARIABLE_GROUPS: {
  id: string;
  label: string;
  items: { key: string; label: string }[];
}[] = [
  {
    id: 'participant',
    label: 'Participant',
    items: [
      { key: 'name', label: 'Full name' },
      { key: 'first_name', label: 'First name' },
      { key: 'last_name', label: 'Last name' },
      { key: 'email', label: 'Email' },
      { key: 'mobile', label: 'Mobile' },
      { key: 'registration_id', label: 'Registration ID' },
    ],
  },
  {
    id: 'links',
    label: 'Links',
    items: [
      { key: 'login_link', label: 'Login link' },
      { key: 'quiz_link', label: 'Quizzes link' },
    ],
  },
  {
    id: 'contest',
    label: 'Contest',
    items: [
      { key: 'form_name', label: 'Form / contest name' },
      { key: 'contest_name', label: 'Contest name' },
      { key: 'sponsor_name', label: 'Sponsor name' },
      { key: 'quiz_names', label: 'Assigned quiz names' },
    ],
  },
];

export const SYSTEM_VARIABLE_KEYS = new Set(
  SYSTEM_VARIABLE_GROUPS.flatMap((group) => group.items.map((item) => item.key)),
);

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

export function formFieldVariables(fields: FormField[]): { key: string; label: string }[] {
  return fields
    .filter((field) => !field.deleted && !isContentType(field.type))
    .map((field) => ({ key: field.key, label: field.label || field.key }));
}

export function variableGroupsForFields(fields: FormField[]) {
  const formItems = formFieldVariables(fields);
  return [
    ...SYSTEM_VARIABLE_GROUPS,
    ...(formItems.length ? [{ id: 'form', label: 'This form', items: formItems }] : []),
  ];
}

export function buildSampleTemplateHtml(fields: FormField[], contestName: string): string {
  const groups = variableGroupsForFields(fields);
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
  </style>
</head>
<body>
  <div class="wrap">
    <div class="hero">
      <h1>Welcome, ${tokenMarkup('first_name')}</h1>
      <p style="margin:0;opacity:.9;">${escapeHtml(contestName || 'Your contest')}</p>
    </div>
    <div class="body">
      <p>Hi ${tokenMarkup('name')},</p>
      <p>You are registered for <strong>${tokenMarkup('contest_name')}</strong> (presented by ${tokenMarkup('sponsor_name')}).</p>
      <p>Your Registration ID is <strong>${tokenMarkup('registration_id')}</strong>.</p>
      <p>
        <a href="${tokenMarkup('login_link')}" style="display:inline-block;background:#1d4ed8;color:#fff;text-decoration:none;padding:12px 18px;border-radius:8px;font-weight:600;">Log in</a>
      </p>
      <p>Assigned quizzes: ${tokenMarkup('quiz_names')}</p>
      <p><a href="${tokenMarkup('quiz_link')}">Open quizzes</a></p>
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
    <div class="footer">Sent for ${tokenMarkup('form_name')} · ${tokenMarkup('email')}</div>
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
