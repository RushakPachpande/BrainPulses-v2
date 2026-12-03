const EMAIL_TAGS = new Set([
  'p',
  'br',
  'strong',
  'em',
  'b',
  'i',
  'ul',
  'ol',
  'li',
  'h2',
  'h3',
  'a',
  'img',
]);

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function isHttpUrl(value: string): boolean {
  try {
    const url = new URL(value);
    return url.protocol === 'http:' || url.protocol === 'https:';
  } catch {
    return false;
  }
}

/**
 * Keep the instruction tags plus links and images.
 * Images may only reference an uploaded file id. Links may only be http(s).
 */
export function sanitizeEmailHtml(html: string): string {
  const withoutDanger = html
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<(script|style|iframe|object|embed)\b[^>]*>[\s\S]*?<\/\1>/gi, '');
  return withoutDanger
    .replace(/<\/?([a-zA-Z0-9]+)([^>]*)>/g, (match, tag: string, rest: string) => {
      const name = tag.toLowerCase();
      if (!EMAIL_TAGS.has(name)) return '';
      if (name === 'br') return '<br>';
      if (match.startsWith('</')) return `</${name}>`;
      if (name === 'a') {
        const href = /href\s*=\s*"([^"]*)"/i.exec(rest)?.[1] ?? '';
        if (!isHttpUrl(href)) return '<a>';
        return `<a href="${href.replaceAll('"', '')}">`;
      }
      if (name === 'img') {
        const fileId = /data-file-id\s*=\s*"([^"]*)"/i.exec(rest)?.[1] ?? '';
        const alt = /alt\s*=\s*"([^"]*)"/i.exec(rest)?.[1] ?? '';
        if (!UUID_RE.test(fileId)) return '';
        const safeAlt = alt.replaceAll('"', '').slice(0, 200);
        return `<img data-file-id="${fileId.toLowerCase()}" alt="${safeAlt}">`;
      }
      return `<${name}>`;
    })
    .trim();
}

export function emailHtmlText(html: string): string {
  return sanitizeEmailHtml(html)
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|h2|h3|li|ul|ol)>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

export function emailImageFileIds(html: string): string[] {
  const ids: string[] = [];
  const re = /data-file-id="([0-9a-f-]{36})"/gi;
  for (const match of sanitizeEmailHtml(html).matchAll(re)) {
    const id = match[1];
    if (id && !ids.includes(id)) ids.push(id);
  }
  return ids;
}
