const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

/** Tags kept for designed HTML emails (inline + internal CSS). */
const EMAIL_TAGS = new Set([
  'html',
  'head',
  'body',
  'meta',
  'title',
  'style',
  'p',
  'br',
  'strong',
  'em',
  'b',
  'i',
  'u',
  's',
  'ul',
  'ol',
  'li',
  'h1',
  'h2',
  'h3',
  'h4',
  'h5',
  'h6',
  'a',
  'img',
  'div',
  'span',
  'table',
  'thead',
  'tbody',
  'tfoot',
  'tr',
  'th',
  'td',
  'caption',
  'colgroup',
  'col',
  'center',
  'hr',
  'blockquote',
  'pre',
  'code',
  'font',
  'sup',
  'sub',
]);

const VOID_TAGS = new Set(['br', 'hr', 'img', 'meta', 'col']);

const ATTR_ALLOWED = new Set([
  'href',
  'src',
  'alt',
  'title',
  'width',
  'height',
  'align',
  'valign',
  'border',
  'cellpadding',
  'cellspacing',
  'bgcolor',
  'color',
  'face',
  'size',
  'colspan',
  'rowspan',
  'style',
  'class',
  'id',
  'role',
  'dir',
  'lang',
  'target',
  'rel',
  'type',
  'charset',
  'content',
  'http-equiv',
  'name',
  'data-file-id',
]);

function isHttpUrl(value: string): boolean {
  try {
    const url = new URL(value);
    return url.protocol === 'http:' || url.protocol === 'https:';
  } catch {
    return false;
  }
}

function scrubCss(css: string): string {
  return css
    .replace(/expression\s*\(/gi, '')
    .replace(/javascript\s*:/gi, '')
    .replace(/-moz-binding\s*:/gi, '')
    .replace(/behavior\s*:/gi, '')
    .replace(/@import\b[^;]*/gi, '');
}

function scrubAttrValue(name: string, raw: string): string | null {
  const value = raw.trim();
  if (/^javascript:/i.test(value) || /^vbscript:/i.test(value) || /^data:/i.test(value)) {
    return null;
  }
  if (name === 'href' || name === 'src') {
    if (name === 'src' && UUID_RE.test(value)) return value.toLowerCase();
    if (!isHttpUrl(value)) return null;
    return value;
  }
  if (name === 'style') return scrubCss(value).slice(0, 4000);
  if (name === 'data-file-id') {
    if (!UUID_RE.test(value)) return null;
    return value.toLowerCase();
  }
  if (name === 'target') return value === '_blank' ? '_blank' : null;
  if (name === 'rel') return 'noopener noreferrer';
  return value.slice(0, 2000);
}

function parseAttrs(rest: string): string {
  const attrs: string[] = [];
  const re = /([a-zA-Z_:][-a-zA-Z0-9_:.]*)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+))/g;
  for (const match of rest.matchAll(re)) {
    const name = (match[1] ?? '').toLowerCase();
    if (name.startsWith('on')) continue;
    if (!ATTR_ALLOWED.has(name)) continue;
    const raw = match[2] ?? match[3] ?? match[4] ?? '';
    const cleaned = scrubAttrValue(name, raw);
    if (cleaned == null) continue;
    attrs.push(`${name}="${cleaned.replaceAll('"', '')}"`);
  }
  return attrs.length ? ` ${attrs.join(' ')}` : '';
}

/**
 * Keep document structure, tables, and CSS (internal `<style>` + inline `style`).
 * Drop scripts, event handlers, javascript: URLs, and CSS expressions.
 */
export function sanitizeEmailHtml(html: string): string {
  const withoutComments = html.replace(/<!--[\s\S]*?-->/g, '');
  const withoutDanger = withoutComments
    .replace(/<(script|iframe|object|embed|link|base)\b[^>]*>[\s\S]*?<\/\1>/gi, '')
    .replace(/<(script|iframe|object|embed|link|base)\b[^>]*\/?>/gi, '');

  return withoutDanger
    .replace(/<style\b([^>]*)>([\s\S]*?)<\/style>/gi, (_m, attrs: string, css: string) => {
      return `<style${parseAttrs(attrs)}>${scrubCss(css)}</style>`;
    })
    .replace(/<\/?([a-zA-Z0-9]+)([^>]*)\/?>/g, (match, tag: string, rest: string) => {
      const name = tag.toLowerCase();
      if (name === 'style') return match.startsWith('</') ? '</style>' : match;
      if (!EMAIL_TAGS.has(name)) return '';
      if (VOID_TAGS.has(name)) {
        if (match.startsWith('</')) return '';
        return `<${name}${parseAttrs(rest)}>`;
      }
      if (match.startsWith('</')) return `</${name}>`;
      return `<${name}${parseAttrs(rest)}>`;
    })
    .trim();
}

export function emailHtmlText(html: string): string {
  return sanitizeEmailHtml(html)
    .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, '')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|h1|h2|h3|h4|h5|h6|li|ul|ol|tr|div|table)>/gi, '\n')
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
