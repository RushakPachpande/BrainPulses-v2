export const EMAIL_PLACEHOLDERS = [
  'name',
  'first_name',
  'registration_id',
  'login_link',
  'quiz_names',
  'form_name',
] as const;

export type EmailPlaceholder = (typeof EMAIL_PLACEHOLDERS)[number];

const PLACEHOLDER_RE = /\{([a-z0-9_]+)\}/g;

export function unknownPlaceholders(text: string): string[] {
  const unknown = new Set<string>();
  for (const match of text.matchAll(PLACEHOLDER_RE)) {
    const name = match[1] ?? '';
    if (!EMAIL_PLACEHOLDERS.includes(name as EmailPlaceholder)) unknown.add(name);
  }
  return [...unknown];
}

export function assertKnownPlaceholders(subject: string, body: string): string | null {
  const unknown = [...new Set([...unknownPlaceholders(subject), ...unknownPlaceholders(body)])];
  if (unknown.length === 0) return null;
  return `Unknown placeholder: ${unknown.map((name) => `{${name}}`).join(', ')}.`;
}

function escapeHtml(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
}

export type PlaceholderValues = Record<EmailPlaceholder, string>;

export function fillPlaceholders(
  template: string,
  values: PlaceholderValues,
  html: boolean,
): string {
  return template.replace(PLACEHOLDER_RE, (whole, name: string) => {
    if (!EMAIL_PLACEHOLDERS.includes(name as EmailPlaceholder)) return whole;
    const value = values[name as EmailPlaceholder] ?? '';
    return html ? escapeHtml(value) : value;
  });
}

export const SAMPLE_PLACEHOLDERS: PlaceholderValues = {
  name: 'Riya Kapoor',
  first_name: 'Riya',
  registration_id: 'BP30775153',
  login_link: 'https://example.com/login',
  quiz_names: 'Launch Quiz, English',
  form_name: 'Launch Cup',
};
