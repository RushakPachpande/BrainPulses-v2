import { randomBytes } from 'node:crypto';
import { cacheGet, cacheSet } from '../../lib/cache.js';
import { badRequest, notFound } from '../../lib/errors.js';
import { readInlineImage } from '../files/service.js';
import { publicThankYou, type FormField } from './rules.js';

const TTL_SECONDS = 30 * 60;
const memory = new Map<string, { expires: number; data: PreviewPayload }>();

export type PreviewPayload = {
  organizationId: string;
  contestName: string;
  sponsorName: string;
  welcomeMessage: string | null;
  showContestImage: boolean;
  showSponsorName: boolean;
  showRegistrationCloses: boolean;
  showSeatsLeft: boolean;
  contestImageFileId: string | null;
  sponsorImageFileId: string | null;
  closesAt: string | null;
  seats: number | null;
  registrationCount: number;
  fields: FormField[];
  thankYouEnabled: boolean;
  thankYouKind: 'template' | 'custom' | 'image';
  thankYouTitle: string | null;
  thankYouHtml: string | null;
  thankYouImageFileId: string | null;
  thankYouShowNextSteps: boolean;
  thankYouShowQuizzes: boolean;
  thankYouButtonLabel: string | null;
  thankYouButtonUrl: string | null;
  quizzes: { id: string; name: string; kind: 'quiz' | 'assessment' }[];
};

function cacheKey(token: string) {
  return `contest-form-preview:${token}`;
}

function pruneMemory() {
  const now = Date.now();
  for (const [key, value] of memory) {
    if (value.expires <= now) memory.delete(key);
  }
}

export async function createPreviewSession(
  organizationId: string,
  input: Omit<PreviewPayload, 'organizationId'>,
): Promise<{ token: string }> {
  if (!Array.isArray(input.fields) || input.fields.length === 0) {
    throw badRequest('Add fields to the form before previewing.');
  }
  const token = randomBytes(24).toString('hex');
  const data: PreviewPayload = { ...input, organizationId };
  pruneMemory();
  memory.set(token, { expires: Date.now() + TTL_SECONDS * 1000, data });
  await cacheSet(cacheKey(token), data, TTL_SECONDS);
  return { token };
}

async function loadSession(token: string): Promise<PreviewPayload> {
  pruneMemory();
  const cached = await cacheGet<PreviewPayload>(cacheKey(token));
  if (cached) return cached;
  const local = memory.get(token);
  if (!local || local.expires <= Date.now()) {
    memory.delete(token);
    throw notFound('This preview has expired. Open Preview again from the admin form.');
  }
  return local.data;
}

export async function publicPreviewForm(token: string) {
  const form = await loadSession(token);
  const seatsLeft =
    form.seats == null ? null : Math.max(0, form.seats - (form.registrationCount ?? 0));
  return {
    state: 'open' as const,
    message: '',
    preview: true as const,
    form: {
      slug: null,
      contestName: form.contestName || 'Contest name',
      sponsorName: form.sponsorName || '',
      welcomeMessage: form.welcomeMessage,
      showContestImage: form.showContestImage,
      showSponsorName: form.showSponsorName,
      showRegistrationCloses: form.showRegistrationCloses,
      showSeatsLeft: form.showSeatsLeft && form.seats != null,
      contestImage: Boolean(form.showContestImage && form.contestImageFileId),
      sponsorImage: Boolean(form.showSponsorName && form.sponsorImageFileId),
      closesAt: form.closesAt,
      seats: form.seats,
      seatsLeft,
      fields: form.fields.filter((field) => !field.deleted),
      domainRestriction: false,
      allowedDomains: [] as string[],
      domainMessage: '',
      thankYou: publicThankYou({
        enabled: form.thankYouEnabled,
        kind: form.thankYouKind,
        title: form.thankYouTitle,
        html: form.thankYouHtml,
        hasImage: Boolean(form.thankYouImageFileId),
        showNextSteps: form.thankYouShowNextSteps,
        showQuizzes: form.thankYouShowQuizzes,
        quizzes: form.quizzes,
        buttonLabel: form.thankYouButtonLabel,
        buttonUrl: form.thankYouButtonUrl,
      }),
    },
  };
}

export async function publicPreviewImage(
  token: string,
  which: 'contest' | 'sponsor' | 'thank-you',
) {
  const form = await loadSession(token);
  let fileId: string | null = null;
  if (which === 'contest') fileId = form.contestImageFileId;
  else if (which === 'sponsor') fileId = form.sponsorImageFileId;
  else if (form.thankYouEnabled && form.thankYouKind === 'image') {
    fileId = form.thankYouImageFileId;
  }
  if (!fileId) throw notFound('Image not found.');
  return readInlineImage(form.organizationId, fileId);
}

export async function publicPreviewFieldImage(token: string, fieldId: string) {
  const form = await loadSession(token);
  const field = form.fields.find(
    (item) => item.id === fieldId && item.type === 'image' && !item.deleted,
  );
  if (!field?.imageFileId) throw notFound('Image not found.');
  return readInlineImage(form.organizationId, field.imageFileId);
}
