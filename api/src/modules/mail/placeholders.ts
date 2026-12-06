import { CONTENT_TYPES, type FormField, type AnswerValue } from '../contest-forms/rules.js';

/** Built-in tokens every registration email may use. */
export const SYSTEM_PLACEHOLDERS = [
  'name',
  'first_name',
  'last_name',
  'email',
  'mobile',
  'registration_id',
  'login_link',
  'quiz_link',
  'quiz_names',
  'form_name',
  'contest_name',
  'sponsor_name',
] as const;

export type SystemPlaceholder = (typeof SYSTEM_PLACEHOLDERS)[number];

/** Prefer {{token}}; still accept legacy {token} so saved emails keep working. */
const DOUBLE_RE = /\{\{([a-z0-9_]+)\}\}/g;
const SINGLE_RE = /\{([a-z0-9_]+)\}/g;

export function extractPlaceholders(text: string): string[] {
  const found = new Set<string>();
  for (const match of text.matchAll(DOUBLE_RE)) {
    if (match[1]) found.add(match[1]);
  }
  for (const match of text.matchAll(SINGLE_RE)) {
    if (match[1]) found.add(match[1]);
  }
  return [...found];
}

export function answerFieldKeys(fields: FormField[]): string[] {
  return fields
    .filter((field) => !field.deleted && !CONTENT_TYPES.includes(field.type))
    .map((field) => field.key)
    .filter(Boolean);
}

export function unknownPlaceholders(text: string, allowedExtra: readonly string[] = []): string[] {
  const allowed = new Set<string>([...SYSTEM_PLACEHOLDERS, ...allowedExtra]);
  return extractPlaceholders(text).filter((name) => !allowed.has(name));
}

export function assertKnownPlaceholders(
  subject: string,
  body: string,
  allowedExtra: readonly string[] = [],
): string | null {
  const unknown = [
    ...new Set([
      ...unknownPlaceholders(subject, allowedExtra),
      ...unknownPlaceholders(body, allowedExtra),
    ]),
  ];
  if (unknown.length === 0) return null;
  return `Unknown placeholder: ${unknown.map((name) => `{{${name}}}`).join(', ')}.`;
}

function escapeHtml(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
}

export type PlaceholderValues = Record<string, string>;

export function fillPlaceholders(
  template: string,
  values: PlaceholderValues,
  html: boolean,
): string {
  const replace = (_whole: string, name: string) => {
    const value = values[name] ?? '';
    return html ? escapeHtml(value) : value;
  };
  // Double braces first so leftover singles are not nested.
  return template.replace(DOUBLE_RE, replace).replace(SINGLE_RE, replace);
}

export function formatAnswerValue(
  field: FormField,
  value: AnswerValue | undefined,
): string {
  if (value == null) return '';
  if (typeof value === 'boolean') return value ? 'Yes' : 'No';
  if (Array.isArray(value)) {
    const labels = value.map((id) => field.options?.find((opt) => opt.id === id)?.label ?? id);
    return labels.filter(Boolean).join(', ');
  }
  if (typeof value === 'string') {
    if (field.type === 'dropdown' || field.type === 'radio') {
      return field.options?.find((opt) => opt.id === value)?.label ?? value;
    }
    return value.trim();
  }
  return '';
}

export function valuesFromAnswers(
  fields: FormField[],
  answers: Record<string, AnswerValue>,
): PlaceholderValues {
  const out: PlaceholderValues = {};
  for (const field of fields) {
    if (field.deleted || CONTENT_TYPES.includes(field.type)) continue;
    out[field.key] = formatAnswerValue(field, answers[field.id]);
  }
  return out;
}

export const SAMPLE_PLACEHOLDERS: Record<SystemPlaceholder, string> = {
  name: 'Riya Kapoor',
  first_name: 'Riya',
  last_name: 'Kapoor',
  email: 'riya@example.com',
  mobile: '+91 98765 43210',
  registration_id: 'BP30775153',
  login_link: 'https://example.com/login',
  quiz_link: 'https://example.com/quizzes',
  quiz_names: 'Launch Quiz, English',
  form_name: 'Launch Cup',
  contest_name: 'Launch Cup',
  sponsor_name: 'NextGenInnov8',
};

/** Legacy export used by older call sites / tests. */
export const EMAIL_PLACEHOLDERS = SYSTEM_PLACEHOLDERS;
export type EmailPlaceholder = SystemPlaceholder;
