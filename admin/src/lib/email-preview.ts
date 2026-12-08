import { apiGetBlob } from '@/lib/api-client';
import { isContentType, type FormField } from '@/lib/contest-form';
import type { ActivityKind } from '@/lib/email-variables';

const FILE_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const TOKEN_RE = /\{\{([a-z0-9_]+)\}\}|\{([a-z0-9_]+)\}/g;

export function emailNeedsNewTab(html: string) {
  return (
    /<style\b/i.test(html) ||
    /<!DOCTYPE/i.test(html) ||
    /<html\b/i.test(html) ||
    /<img\b/i.test(html) ||
    /\{\{?(?:sponsor_image|contest_image|quiz_image|assessment_image)\}?\}/.test(html)
  );
}

export function fillTemplatePreview(
  html: string,
  form?: {
    contestName: string;
    sponsorName: string;
    contestImageFileId: string | null;
    sponsorImageFileId: string | null;
    fields: FormField[];
    quizzes: { name: string; kind?: ActivityKind; imageFileId?: string | null }[];
  },
): string {
  const quizzes = (form?.quizzes ?? []).filter((quiz) => quiz.kind === 'quiz');
  const assessments = (form?.quizzes ?? []).filter((quiz) => quiz.kind === 'assessment');
  const text: Record<string, string> = {
    login_link: 'https://participant.example/login',
    quiz_link: 'https://participant.example/quizzes',
    contest_name: form?.contestName || 'Contest',
    form_name: form?.contestName || 'Contest',
    sponsor_name: form?.sponsorName || 'Sponsor',
    registration_id: 'BP30775153',
    quiz_names: quizzes.map((quiz) => quiz.name).join(', '),
    assessment_names: assessments.map((quiz) => quiz.name).join(', '),
  };
  for (const field of form?.fields ?? []) {
    if (field.deleted || isContentType(field.type)) continue;
    text[field.key] = field.label || field.key;
  }
  const images: Record<string, string> = {
    sponsor_image: imageTag(form?.sponsorImageFileId, form?.sponsorName || 'Sponsor'),
    contest_image: imageTag(form?.contestImageFileId, form?.contestName || 'Contest'),
    quiz_image: quizzes.map((quiz) => imageTag(quiz.imageFileId, quiz.name)).join(''),
    assessment_image: assessments.map((quiz) => imageTag(quiz.imageFileId, quiz.name)).join(''),
  };
  return html.replace(TOKEN_RE, (whole, double: string | undefined, single: string | undefined) => {
    const key = double || single || '';
    if (key in images) return images[key] ?? '';
    if (key in text) return escapeHtml(text[key] ?? '');
    return whole;
  });
}

/** Load private file images and put a real src on each img, in any attribute order. */
export async function prepareEmailPreviewHtml(html: string): Promise<string> {
  return inlineFileImages(html);
}

export async function openEmailPreviewTab(html: string): Promise<boolean> {
  const prepared = await prepareEmailPreviewHtml(html);
  const blob = new Blob([prepared], { type: 'text/html' });
  const url = URL.createObjectURL(blob);
  const opened = window.open(url, '_blank', 'noopener,noreferrer');
  if (!opened) {
    URL.revokeObjectURL(url);
    return false;
  }
  window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
  return true;
}

function imageTag(fileId: string | null | undefined, alt: string) {
  if (!fileId || !FILE_ID.test(fileId)) return '';
  return `<img data-file-id="${fileId}" alt="${alt.replace(/["<>]/g, '')}">`;
}

function escapeHtml(value: string) {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
}

const IMG_TAG = /<img\b([^>]*?)\/?>/gi;
const FILE_ATTR = /data-file-id\s*=\s*["']([0-9a-f-]{36})["']/i;
const SRC_OR_FILE = /\s(?:src|data-file-id)\s*=\s*(?:"[^"]*"|'[^']*'|[^\s"'=<>`]+)/gi;

async function inlineFileImages(html: string) {
  const ids = [...html.matchAll(/data-file-id\s*=\s*["']([0-9a-f-]{36})["']/gi)].map(
    (match) => match[1] ?? '',
  );
  const sources = new Map<string, string>();
  for (const id of [...new Set(ids)].filter(Boolean)) {
    try {
      const blob = await apiGetBlob(`/api/files/${id}`);
      sources.set(id.toLowerCase(), await blobToDataUrl(blob));
    } catch {
      // A missing file stays as a broken image in the preview.
    }
  }
  return html.replace(IMG_TAG, (match, rest: string) => {
    const file = rest.match(FILE_ATTR);
    if (!file?.[1]) return match;
    const src = sources.get(file[1].toLowerCase());
    if (!src) return match;
    return `<img${rest.replace(SRC_OR_FILE, '')} src="${src}">`;
  });
}

function blobToDataUrl(blob: Blob) {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error ?? new Error('Could not read the image.'));
    reader.readAsDataURL(blob);
  });
}
