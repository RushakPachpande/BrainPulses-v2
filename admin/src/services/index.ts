import { ApiError } from '@/lib/api-client';
import {
  apiDownloadBlob,
  apiGetData,
  apiGetList,
  apiPatchData,
  apiPostData,
  apiPostFormData,
  apiRequest,
  type ListEnvelope,
} from '@/lib/api-client';
import { invalidateAdmin } from '@/lib/query-client';
import {
  QA_UPLOAD_IMAGE_SIZE_CAPPING,
  UPLOAD_IMAGE_SIZE_CAPPING,
  formatUploadMegabytes,
} from '@/lib/upload-limits';
import {
  buildReportSummaryFromResults,
  mapActivityFromApi,
  mapBankFromApi,
  mapDashboardFromApi,
  mapRegistrationFromApi,
  mapResultFromApi,
  mapParticipantFromApi,
  mapUserFromApi,
} from './api-mappers';
import {
  fixturesGetActivities,
  fixturesGetDashboard,
  fixturesGetQuestionBanks,
  fixturesGetRegistrations,
  fixturesGetReportSummary,
  fixturesGetResults,
  fixturesGetParticipants,
  fixturesGetUsers,
} from './fixtures-sync';
import type {
  ActivityDetail,
  ActivityKind,
  ActivityRoundLocalQuestion,
  ActivitySettings,
  RoundBehaviourSettings,
  AdminUser,
  Contest,
  ImageLibraryPurpose,
  LibraryImage,
  Sponsor,
  DashboardData,
  QuestionBank,
  ReportSummaryRow,
  ResultDetail,
  Participant,
} from './types';

export type {
  ActivityKind,
  ActivityDetail,
  ActivityRoundDetail,
  ActivityRoundLocalQuestion,
  ActivityRegistrationField,
  ActivitySettings,
  QuizActivitySettings,
  RoundBehaviourSettings,
  DurationMode,
  Sponsor,
  Contest,
  ImageLibraryPurpose,
  LibraryImage,
  Participant,
  AdminUser,
  DashboardData,
  ResultDetail,
  ResultRow,
} from './types';

/** Fixtures are a local DEV-only bypass. Production builds always hit the API. */
const useFixtures = import.meta.env.DEV && import.meta.env.VITE_USE_FIXTURES === 'true';

type ApiParticipantRow = Parameters<typeof mapParticipantFromApi>[0];
type ApiUserRow = Parameters<typeof mapUserFromApi>[0];
type ApiActivityRow = Parameters<typeof mapActivityFromApi>[0];
type ApiBankRow = Parameters<typeof mapBankFromApi>[0];
type ApiRegistrationRow = Parameters<typeof mapRegistrationFromApi>[0];
type ApiResultRow = Parameters<typeof mapResultFromApi>[0];
type ApiDashboardSummary = Parameters<typeof mapDashboardFromApi>[0];

export async function getParticipants(signal?: AbortSignal): Promise<Participant[]> {
  if (useFixtures) return fixturesGetParticipants();
  const rows = await apiGetList<ApiParticipantRow>('/api/participants', { limit: 100 }, { signal });
  return rows.map(mapParticipantFromApi);
}

export async function getUsers(signal?: AbortSignal): Promise<AdminUser[]> {
  if (useFixtures) return fixturesGetUsers();
  const rows = await apiGetList<ApiUserRow>('/api/users', { limit: 100 }, { signal });
  return rows.map(mapUserFromApi);
}

export async function getUser(membershipId: string, signal?: AbortSignal): Promise<AdminUser> {
  if (useFixtures) {
    const rows = await getUsers(signal);
    const found = rows.find((u) => u.id === membershipId);
    if (!found) throw new Error('User not found');
    return found;
  }
  const row = await apiGetData<ApiUserRow>(`/api/users/${membershipId}`, { signal });
  return mapUserFromApi(row);
}

const IMAGE_TYPES = new Set(['image/png', 'image/jpeg', 'image/webp']);
const QUESTION_IMAGE_TYPES = new Set(['image/png', 'image/jpeg', 'image/webp', 'image/gif']);
const imageCapLabel = formatUploadMegabytes(UPLOAD_IMAGE_SIZE_CAPPING);
const questionImageCapLabel = formatUploadMegabytes(QA_UPLOAD_IMAGE_SIZE_CAPPING);

async function uploadImageFile(
  file: File,
  options: { purpose: 'catalog' | 'question'; maxBytes: number; tooLarge: string },
) {
  if (file.size <= 0 || file.size > options.maxBytes) {
    throw new ApiError(400, 'VALIDATION_ERROR', options.tooLarge);
  }
  const started = await apiPostData<{ id: string }>('/api/files/initiate', {
    originalName: file.name || 'image',
    mimeType: file.type,
    sizeBytes: file.size,
    purpose: options.purpose,
  });
  await apiRequest(`/api/files/${started.id}/content`, {
    method: 'PUT',
    headers: { 'Content-Type': file.type },
    body: file,
  });
  invalidateAdmin(['imageLibrary']);
  return started.id;
}

export async function getImageLibraryPage(
  params: {
    purpose: ImageLibraryPurpose;
    q?: string;
    cursor?: string;
    limit?: number;
  },
  signal?: AbortSignal,
): Promise<ListEnvelope<LibraryImage>> {
  if (useFixtures) {
    return {
      data: [],
      page: { limit: params.limit ?? 24, nextCursor: null, hasMore: false, total: 0 },
    };
  }
  const qs = new URLSearchParams({ purpose: params.purpose, limit: String(params.limit ?? 24) });
  if (params.q) qs.set('q', params.q);
  if (params.cursor) qs.set('cursor', params.cursor);
  return apiRequest<ListEnvelope<LibraryImage>>(
    `/api/files/images?${qs.toString()}`,
    signal ? { signal } : undefined,
  );
}

export async function uploadCatalogImage(file: File): Promise<string> {
  if (!IMAGE_TYPES.has(file.type)) {
    throw new ApiError(400, 'VALIDATION_ERROR', 'Image must be PNG, JPEG, or WebP.');
  }
  if (file.size <= 0 || file.size > UPLOAD_IMAGE_SIZE_CAPPING) {
    throw new ApiError(400, 'VALIDATION_ERROR', `Image must be ${imageCapLabel} or smaller.`);
  }
  return uploadImageFile(file, {
    purpose: 'catalog',
    maxBytes: UPLOAD_IMAGE_SIZE_CAPPING,
    tooLarge: `Image must be ${imageCapLabel} or smaller.`,
  });
}

export async function uploadQuestionImage(file: File): Promise<string> {
  if (!QUESTION_IMAGE_TYPES.has(file.type)) {
    throw new ApiError(400, 'VALIDATION_ERROR', 'Image must be PNG, JPEG, WebP, or GIF.');
  }
  if (file.size <= 0 || file.size > QA_UPLOAD_IMAGE_SIZE_CAPPING) {
    throw new ApiError(
      400,
      'VALIDATION_ERROR',
      `Question and answer images must be ${questionImageCapLabel} or smaller.`,
    );
  }
  return uploadImageFile(file, {
    purpose: 'question',
    maxBytes: QA_UPLOAD_IMAGE_SIZE_CAPPING,
    tooLarge: `Question and answer images must be ${questionImageCapLabel} or smaller.`,
  });
}

export async function getSponsors(signal?: AbortSignal): Promise<Sponsor[]> {
  const rows = await apiGetList<Sponsor>(
    '/api/sponsors',
    {
      limit: 100,
      sort: 'name',
      order: 'asc',
    },
    { signal },
  );
  return rows;
}

export async function getSponsor(id: string, signal?: AbortSignal): Promise<Sponsor> {
  return apiGetData<Sponsor>(`/api/sponsors/${id}`, { signal });
}

export async function createSponsor(payload: { name: string; imageFileId: string }) {
  const data = await apiPostData<Sponsor>('/api/sponsors', payload);
  invalidateAdmin(['sponsors']);
  return data;
}

export async function updateSponsor(id: string, payload: { name?: string; imageFileId?: string }) {
  const data = await apiPatchData<Sponsor>(`/api/sponsors/${id}`, payload);
  invalidateAdmin(['sponsors', 'contests']);
  return data;
}

export async function getContests(sponsorId?: string, signal?: AbortSignal): Promise<Contest[]> {
  const rows = await apiGetList<Contest>(
    '/api/contests',
    {
      limit: 100,
      sort: 'name',
      order: 'asc',
      sponsorId,
    },
    { signal },
  );
  return rows;
}

export async function getContest(id: string, signal?: AbortSignal): Promise<Contest> {
  return apiGetData<Contest>(`/api/contests/${id}`, { signal });
}

export async function createContest(payload: {
  sponsorId: string;
  name: string;
  description?: string;
  imageFileId: string;
}) {
  const data = await apiPostData<Contest>('/api/contests', payload);
  invalidateAdmin(['contests', 'sponsors']);
  return data;
}

export async function updateContest(
  id: string,
  payload: {
    sponsorId?: string;
    name?: string;
    description?: string | null;
    imageFileId?: string;
  },
) {
  const data = await apiPatchData<Contest>(`/api/contests/${id}`, payload);
  invalidateAdmin(['contests']);
  return data;
}

export async function getActivities(kind: ActivityKind, signal?: AbortSignal) {
  if (useFixtures) return fixturesGetActivities(kind);
  const rows = await apiGetList<ApiActivityRow>(
    '/api/activities',
    { kind, limit: 100 },
    { signal },
  );
  return rows.map((row, index) => mapActivityFromApi(row, index));
}

export async function getQuestionBanks(kind: ActivityKind, signal?: AbortSignal) {
  if (useFixtures) return fixturesGetQuestionBanks(kind);
  const rows = await apiGetList<ApiBankRow>('/api/banks', { kind, limit: 100 }, { signal });
  return rows.map(mapBankFromApi);
}

export async function getRegistrations(kind: ActivityKind, signal?: AbortSignal) {
  if (useFixtures) return fixturesGetRegistrations(kind);
  const rows = await apiGetList<ApiRegistrationRow>(
    '/api/registrations',
    { kind, limit: 100 },
    { signal },
  );
  return rows.map(mapRegistrationFromApi);
}

export async function getResults(kind: ActivityKind, signal?: AbortSignal) {
  if (useFixtures) return fixturesGetResults(kind);
  const rows = await apiGetList<ApiResultRow>('/api/results', { kind, limit: 100 }, { signal });
  return rows.map(mapResultFromApi);
}

/** Decorative chart axis labels when callers omit custom labels. Not API/fixture data. */
export function getMonths() {
  return ['Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep'];
}

export async function getDashboard(signal?: AbortSignal): Promise<DashboardData> {
  if (useFixtures) return fixturesGetDashboard();
  const summary = await apiGetData<ApiDashboardSummary>('/api/dashboard/summary', { signal });
  return mapDashboardFromApi(summary);
}

export async function getReportSummary(
  kind: ActivityKind,
  signal?: AbortSignal,
): Promise<ReportSummaryRow[]> {
  if (useFixtures) return [...fixturesGetReportSummary()];
  const results = await getResults(kind, signal);
  return [...buildReportSummaryFromResults(results)];
}

export type ActivityRoundWrite = {
  id?: string;
  name: string;
  sortOrder: number;
  instructions?: string | null;
  durationMinutes?: number | null;
  durationMode?: 'overall' | 'per_question';
  perQuestionSeconds?: number | null;
  presentation?: 'one_at_a_time' | 'all_on_page';
  passMode?: 'percent' | 'score';
  passingPercent?: number | null;
  passingScore?: number | null;
  settings?: RoundBehaviourSettings;
  imageFileId?: string | null;
  bankIds: string[];
};

type ActivityWritePayload = {
  kind?: ActivityKind;
  name?: string;
  subtitle?: string;
  instructions?: string | null;
  endMessage?: string | null;
  imageFileId?: string | null;
  startsAt?: Date | null;
  endsAt?: Date | null;
  durationMinutes?: number | null;
  durationMode?: 'overall' | 'per_question';
  perQuestionSeconds?: number | null;
  passingPercent?: number | null;
  presentation?: 'one_at_a_time' | 'all_on_page';
  bankIds?: string[];
  rounds?: ActivityRoundWrite[];
  code?: string;
  sponsorId?: string;
  contestId?: string;
  settings?: ActivitySettings;
};

function activityBody(payload: ActivityWritePayload) {
  return {
    ...payload,
    startsAt:
      payload.startsAt === undefined
        ? undefined
        : payload.startsAt
          ? payload.startsAt.toISOString()
          : null,
    endsAt:
      payload.endsAt === undefined
        ? undefined
        : payload.endsAt
          ? payload.endsAt.toISOString()
          : null,
  };
}

function mapActivityDetail(
  row: ApiActivityRow & {
    kind: ActivityKind;
    statusKey?: string;
    statusDisplay?: string;
    code?: string;
    durationMinutes?: number | null;
    durationMode?: 'overall' | 'per_question';
    perQuestionSeconds?: number | null;
    passingPercent?: number | null;
    presentation?: string;
    instructions?: string | null;
    endMessage?: string | null;
    imageFileId?: string | null;
    bankIds?: string[];
    sponsorId?: string | null;
    contestId?: string | null;
    sponsor?: { id: string; name: string } | null;
    contest?: { id: string; name: string } | null;
    settings?: ActivitySettings | null;
    startsAt?: string | Date | null;
    endsAt?: string | Date | null;
    rounds?: ActivityDetail['rounds'];
  },
): ActivityDetail {
  const base = mapActivityFromApi(row, 0);
  return {
    ...base,
    code: row.kind === 'quiz' ? '' : (row.code ?? ''),
    kind: row.kind,
    statusKey: row.statusKey ?? row.status.toLowerCase(),
    statusDisplay: row.statusDisplay ?? row.status,
    startsAt: row.startsAt ? new Date(row.startsAt).toISOString() : null,
    endsAt: row.endsAt ? new Date(row.endsAt).toISOString() : null,
    durationMinutes: row.durationMinutes ?? null,
    durationMode: row.durationMode ?? 'overall',
    perQuestionSeconds: row.perQuestionSeconds ?? null,
    passingPercent: row.passingPercent ?? null,
    presentation: (row.presentation as ActivityDetail['presentation']) ?? 'one_at_a_time',
    instructions: row.instructions ?? null,
    endMessage: row.endMessage ?? null,
    imageFileId: row.imageFileId ?? null,
    bankIds: row.bankIds ?? [],
    sponsorId: row.sponsorId ?? null,
    contestId: row.contestId ?? null,
    sponsor: row.sponsor ?? null,
    contest: row.contest ?? null,
    settings: row.settings ?? null,
    rounds: row.rounds,
  };
}

export async function createActivity(
  payload: ActivityWritePayload & { kind: ActivityKind; name: string },
) {
  if (useFixtures) {
    invalidateAdmin(['activities', 'dashboard']);
    return { id: crypto.randomUUID(), code: 'LOCAL' };
  }
  const data = await apiPostData<{ id: string; code?: string }>(
    '/api/activities',
    activityBody(payload),
  );
  invalidateAdmin(['activities', 'dashboard']);
  return data;
}

export async function getActivity(id: string, signal?: AbortSignal): Promise<ActivityDetail> {
  if (useFixtures) {
    const rows = await getActivities('assessment');
    const quizRows = await getActivities('quiz');
    const found = [...rows, ...quizRows].find((a) => a.id === id);
    if (!found) throw new Error('Activity not found');
    return {
      ...found,
      code: 'LOCAL',
      kind: 'assessment',
      statusKey: found.status.toLowerCase(),
      startsAt: null,
      endsAt: null,
      durationMinutes: 60,
      durationMode: 'overall',
      perQuestionSeconds: null,
      passingPercent: 40,
      presentation: 'one_at_a_time',
      instructions: null,
      endMessage: null,
      imageFileId: null,
      bankIds: [],
      sponsorId: null,
      contestId: null,
      sponsor: null,
      contest: null,
      settings: null,
      rounds: [
        {
          id: 'fixture-round-1',
          name: 'Round 1',
          sortOrder: 0,
          durationMinutes: 60,
          durationMode: 'overall',
          perQuestionSeconds: null,
          presentation: 'one_at_a_time',
          passMode: 'percent',
          passingPercent: 40,
          passingScore: null,
          settings: {
            shuffleQuestions: true,
            shuffleOptions: true,
            scoreRelease: 'after_submit',
            answersVisibleToParticipant: false,
            allowPrevious: true,
            showQuestionPanel: true,
            questionsCompulsory: true,
            negativeMarkingEnabled: false,
            negativeMarkPoints: 0,
            maxAttempts: 1,
            questionLimit: null,
            passRequired: true,
            onExit: 'keep_timer',
            discardUsesAttempt: true,
          },
          imageFileId: null,
          bankIds: [],
          banksDetail: [],
          localBankId: null,
          localQuestionCount: 0,
          localQuestions: [],
        },
      ],
    };
  }
  const row = await apiGetData<Parameters<typeof mapActivityDetail>[0]>(`/api/activities/${id}`, {
    signal,
  });
  return mapActivityDetail(row);
}

export type RoundQuestionWrite = {
  type:
    | 'single_mcq'
    | 'multiple_mcq'
    | 'true_false'
    | 'numeric'
    | 'short_text'
    | 'long_text'
    | 'passage'
    | 'match'
    | 'image_mcq'
    | 'image_selection'
    | 'comprehension_mcq';
  question: string;
  points?: number;
  code?: string;
  options?: { label: string; body: string; isCorrect: boolean; imageUrl?: string | null }[];
  answerKey?: Record<string, unknown>;
};

export async function createRoundQuestion(
  activityId: string,
  roundId: string,
  payload: RoundQuestionWrite,
) {
  if (useFixtures) {
    return {
      id: crypto.randomUUID(),
      code: 'Q-LOCAL',
      type: payload.type,
      question: payload.question,
      points: payload.points ?? 1,
      isActive: true,
      options: (payload.options ?? []).map((o, i) => ({
        id: crypto.randomUUID(),
        label: o.label,
        body: o.body,
        sortOrder: i,
      })),
    };
  }
  return apiPostData<ActivityRoundLocalQuestion>(
    `/api/activities/${activityId}/rounds/${roundId}/questions`,
    payload,
  );
}

export async function deleteRoundQuestion(
  activityId: string,
  roundId: string,
  questionId: string,
  password: string,
) {
  if (useFixtures) return;
  await apiRequest(`/api/activities/${activityId}/rounds/${roundId}/questions/${questionId}`, {
    method: 'DELETE',
    body: JSON.stringify({ password }),
  });
}

export async function updateActivity(id: string, payload: ActivityWritePayload) {
  if (useFixtures) {
    invalidateAdmin(['activities', 'dashboard']);
    return { id, ...payload };
  }
  const data = await apiPatchData(`/api/activities/${id}`, activityBody(payload));
  invalidateAdmin(['activities', 'dashboard']);
  return data;
}

export async function getSettingsGroup(group: 'general', signal?: AbortSignal) {
  if (useFixtures) return { group, values: {} as Record<string, unknown> };
  return apiGetData<{ group: string; values: Record<string, unknown> }>(`/api/settings/${group}`, {
    signal,
  });
}

export async function patchSettingsGroup(group: 'general', values: Record<string, unknown>) {
  if (useFixtures) {
    invalidateAdmin(['settings']);
    return { group, values };
  }
  const data = await apiPatchData<{ group: string; values: Record<string, unknown> }>(
    `/api/settings/${group}`,
    { values },
  );
  invalidateAdmin(['settings']);
  return data;
}

export async function updateMembershipAccess(
  membershipId: string,
  patch: {
    name?: string;
    email?: string;
    assessmentAccess?: 'full' | 'edit' | 'view' | 'none';
    quizAccess?: 'full' | 'edit' | 'view' | 'none';
    isActive?: boolean;
    role?: 'super_admin' | 'admin';
  },
) {
  if (useFixtures) {
    invalidateAdmin(['users']);
    return patch;
  }
  const data = await apiPatchData(`/api/users/${membershipId}`, patch);
  invalidateAdmin(['users']);
  return data;
}

function idempotencyHeaders(key?: string): Record<string, string> {
  return { 'Idempotency-Key': key ?? crypto.randomUUID() };
}

export async function publishActivity(activityId: string, idempotencyKey?: string) {
  if (useFixtures) {
    invalidateAdmin(['activities', 'dashboard', 'registrations']);
    return { id: activityId };
  }
  const data = await apiPostData(
    `/api/activities/${activityId}/publish`,
    undefined,
    idempotencyHeaders(idempotencyKey),
  );
  invalidateAdmin(['activities', 'dashboard', 'registrations']);
  return data;
}

export async function archiveActivity(activityId: string, idempotencyKey?: string) {
  if (useFixtures) {
    invalidateAdmin(['activities', 'dashboard']);
    return { id: activityId };
  }
  const data = await apiPostData(
    `/api/activities/${activityId}/archive`,
    undefined,
    idempotencyHeaders(idempotencyKey),
  );
  invalidateAdmin(['activities', 'dashboard']);
  return data;
}

/** Permanently deletes a quiz or assessment and related attempts, results, and registrations. */
export async function deleteActivity(activityId: string, password: string) {
  if (useFixtures) {
    invalidateAdmin(['activities', 'registrations', 'results', 'resultsSummary', 'dashboard']);
    return { id: activityId, deleted: true as const };
  }
  const data = await apiRequest<{ data: { id: string; deleted: true } }>(
    `/api/activities/${activityId}`,
    { method: 'DELETE', body: JSON.stringify({ password }) },
  );
  invalidateAdmin(['activities', 'registrations', 'results', 'resultsSummary', 'dashboard']);
  return data.data;
}

/** Super admin: permanently delete one assessment round and its attempts. */
export async function deleteAssessmentRound(activityId: string, roundId: string, password: string) {
  if (useFixtures) {
    invalidateAdmin(['activities', 'registrations', 'results', 'resultsSummary', 'dashboard']);
    return { id: roundId, deleted: true as const };
  }
  const data = await apiRequest<{ data: { id: string; deleted: true } }>(
    `/api/activities/${activityId}/rounds/${roundId}`,
    { method: 'DELETE', body: JSON.stringify({ password }) },
  );
  invalidateAdmin(['activities', 'registrations', 'results', 'resultsSummary', 'dashboard']);
  return data.data;
}

export async function createParticipant(payload: {
  name: string;
  email: string;
  phone?: string;
  course?: string;
  city?: string;
  cohort?: string;
  code?: string;
}) {
  if (useFixtures) {
    invalidateAdmin(['participants', 'dashboard']);
    return { id: crypto.randomUUID(), code: payload.code ?? 'LOCAL' };
  }
  const data = await apiPostData<{ id: string; code: string }>('/api/participants', payload);
  invalidateAdmin(['participants', 'dashboard']);
  return data;
}

export async function updateParticipant(
  id: string,
  payload: {
    name?: string;
    email?: string;
    phone?: string | null;
    course?: string | null;
    city?: string | null;
    cohort?: string | null;
    isActive?: boolean;
  },
) {
  if (useFixtures) {
    invalidateAdmin(['participants', 'registrations', 'dashboard']);
    return { id, ...payload };
  }
  const data = await apiPatchData(`/api/participants/${id}`, payload);
  invalidateAdmin(['participants', 'registrations', 'dashboard']);
  return data;
}

export async function disqualifyAttempt(attemptId: string, note?: string) {
  if (useFixtures) return { id: attemptId };
  return apiPostData(`/api/admin/attempts/${attemptId}/disqualify`, { note });
}

export async function requalifyAttempt(attemptId: string) {
  if (useFixtures) return { id: attemptId };
  return apiPostData(`/api/admin/attempts/${attemptId}/requalify`);
}

export async function grantReattempt(
  activityId: string,
  payload: { participantId: string; mode: 'continue' | 'restart'; note?: string },
) {
  if (useFixtures) return { id: crypto.randomUUID(), ...payload };
  return apiPostData(`/api/activities/${activityId}/reattempts`, payload);
}

export async function deactivateParticipant(id: string) {
  if (useFixtures) {
    invalidateAdmin(['participants', 'dashboard']);
    return { id };
  }
  const data = await apiPostData(`/api/participants/${id}/deactivate`);
  invalidateAdmin(['participants', 'dashboard']);
  return data;
}

export async function deactivateParticipants(ids: string[]) {
  if (useFixtures) {
    invalidateAdmin(['participants', 'dashboard']);
    return { updated: ids.length };
  }
  const data = await apiPostData<{ updated: number }>('/api/participants/deactivate', { ids });
  invalidateAdmin(['participants', 'dashboard']);
  return data;
}

export async function activateParticipants(ids: string[]) {
  if (useFixtures) {
    invalidateAdmin(['participants', 'dashboard']);
    return { updated: ids.length };
  }
  const data = await apiPostData<{ updated: number }>('/api/participants/activate', { ids });
  invalidateAdmin(['participants', 'dashboard']);
  return data;
}

export async function getParticipant(id: string, signal?: AbortSignal) {
  if (useFixtures) {
    const rows = await getParticipants(signal);
    const found = rows.find((s) => s.id === id);
    if (!found) throw new Error('Participant not found');
    return found;
  }
  const row = await apiGetData<ApiParticipantRow>(`/api/participants/${id}`, { signal });
  return mapParticipantFromApi(row);
}

export async function inviteUser(payload: {
  name: string;
  email: string;
  password: string;
  role?: 'super_admin' | 'admin';
  assessmentAccess?: 'full' | 'edit' | 'view' | 'none';
  quizAccess?: 'full' | 'edit' | 'view' | 'none';
}) {
  if (useFixtures) {
    invalidateAdmin(['users', 'dashboard']);
    return { id: crypto.randomUUID() };
  }
  const data = await apiPostData('/api/users/invite', payload);
  invalidateAdmin(['users', 'dashboard']);
  return data;
}

export async function deactivateMembership(membershipId: string) {
  if (useFixtures) {
    invalidateAdmin(['users']);
    return { id: membershipId };
  }
  const data = await apiPostData(`/api/users/${membershipId}/deactivate`);
  invalidateAdmin(['users']);
  return data;
}

/** Permanently deletes the user account and all org memberships. */
export async function deleteUserCompletely(membershipId: string, password: string) {
  if (useFixtures) {
    invalidateAdmin(['users', 'dashboard']);
    return { deleted: true as const, email: '' };
  }
  const body = await apiRequest<{ data: { deleted: true; email: string } }>(
    `/api/users/${membershipId}`,
    { method: 'DELETE', body: JSON.stringify({ password }) },
  );
  invalidateAdmin(['users', 'dashboard']);
  return body.data;
}

/** Super admin resets another user's password (membership id). */
export async function resetUserPassword(
  membershipId: string,
  payload: { password: string; confirmPassword: string; mustChangePassword: boolean },
) {
  if (useFixtures) {
    return { ok: true as const, self: false };
  }
  return apiPostData<{ ok: true; self: boolean }>(`/api/users/${membershipId}/password`, payload);
}

export async function getAuditAdmins(signal?: AbortSignal): Promise<AdminUser[]> {
  if (useFixtures) return [];
  const rows = await apiGetList<ApiUserRow>('/api/audit-admins', { limit: 100 }, { signal });
  return rows.map(mapUserFromApi);
}

export async function createAuditAdmin(payload: {
  name: string;
  email: string;
  password: string;
  isActive: boolean;
}) {
  const data = await apiPostData('/api/audit-admins', payload);
  invalidateAdmin(['auditAdmins']);
  return data;
}

export async function updateAuditAdmin(
  membershipId: string,
  payload: { name?: string; email?: string; isActive?: boolean },
) {
  const data = await apiPatchData(`/api/audit-admins/${membershipId}`, payload);
  invalidateAdmin(['auditAdmins']);
  return data;
}

export async function resetAuditAdminPassword(
  membershipId: string,
  payload: { password: string; confirmPassword: string; mustChangePassword: boolean },
) {
  return apiPostData<{ ok: true; self: boolean }>(
    `/api/audit-admins/${membershipId}/password`,
    payload,
  );
}

export async function deleteAuditAdmin(membershipId: string, password: string) {
  const body = await apiRequest<{ data: { deleted: true; email: string } }>(
    `/api/audit-admins/${membershipId}`,
    { method: 'DELETE', body: JSON.stringify({ password }) },
  );
  invalidateAdmin(['auditAdmins']);
  return body.data;
}

/** Change the signed-in user's password. Forced change returns a new session. */
export async function changeOwnPassword(payload: {
  currentPassword?: string;
  newPassword: string;
  confirmPassword: string;
}): Promise<
  | { status: 'signed_out'; ok: true }
  | {
      status: 'authenticated';
      session: {
        accessToken: string;
        user: { id: string; email: string; name: string; mustChangePassword: boolean };
        organization: { id: string; name: string; slug: string };
        membership: {
          id: string;
          role: string;
          assessmentAccess: string;
          quizAccess: string;
        };
      };
    }
> {
  if (useFixtures) {
    return { status: 'signed_out', ok: true };
  }
  return apiPostData('/api/auth/password', payload);
}

export type SpreadsheetImportResult = {
  created: number;
  issues: { row: number; message: string }[];
  ignoredColumns?: string[];
};

const XLSX_IMPORT_MAX_BYTES = 10 * 1024 * 1024;

function assertXlsxImportFile(file: File) {
  if (!/\.xlsx$/i.test(file.name) || /\.xlsx\./i.test(file.name)) {
    throw new Error(
      'Upload an Excel (.xlsx) file only. Download Sample Excel for the correct template.',
    );
  }
  if (file.size > XLSX_IMPORT_MAX_BYTES) {
    throw new Error('File is too large (max 10 MB).');
  }
}

export async function importParticipants(file: File): Promise<SpreadsheetImportResult> {
  assertXlsxImportFile(file);
  if (useFixtures) {
    return { created: 0, issues: [{ row: 0, message: 'Import is unavailable in fixture mode.' }] };
  }
  const form = new FormData();
  form.append('file', file);
  const data = await apiPostFormData<SpreadsheetImportResult | { jobId: string; status: string }>(
    '/api/participants/import',
    form,
    idempotencyHeaders(),
    { blocking: true, timeoutMs: 120_000 },
  );
  const { resolveImportResult } = await import('@/lib/jobs');
  const result = await resolveImportResult(data);
  invalidateAdmin(['participants', 'dashboard']);
  return result;
}

export async function downloadParticipantsSample(): Promise<void> {
  if (useFixtures) throw new Error('Sample download is unavailable in fixture mode.');
  await apiDownloadBlob('/api/participants/sample.xlsx', 'brainpulses-participants-sample.xlsx');
}

export async function deleteParticipant(participantId: string, password: string) {
  if (useFixtures) {
    invalidateAdmin(['participants', 'registrations', 'results', 'dashboard']);
    return { deleted: true as const, email: '' };
  }
  const body = await apiRequest<{ data: { deleted: true; email: string } }>(
    `/api/participants/${participantId}`,
    { method: 'DELETE', body: JSON.stringify({ password }) },
  );
  invalidateAdmin(['participants', 'registrations', 'results', 'dashboard']);
  return body.data;
}

export async function deleteSponsor(sponsorId: string, password: string) {
  if (useFixtures) {
    invalidateAdmin(['sponsors']);
    return { deleted: true as const, name: '' };
  }
  const body = await apiRequest<{ data: { deleted: true; name: string } }>(
    `/api/sponsors/${sponsorId}`,
    { method: 'DELETE', body: JSON.stringify({ password }) },
  );
  invalidateAdmin(['sponsors']);
  return body.data;
}

export async function deleteContest(contestId: string, password: string) {
  if (useFixtures) {
    invalidateAdmin(['contests']);
    return { deleted: true as const, name: '' };
  }
  const body = await apiRequest<{ data: { deleted: true; name: string } }>(
    `/api/contests/${contestId}`,
    { method: 'DELETE', body: JSON.stringify({ password }) },
  );
  invalidateAdmin(['contests']);
  return body.data;
}

export async function createQuestionBank(payload: {
  kind: ActivityKind;
  name: string;
  description?: string;
  presentation?: 'one_at_a_time' | 'all_on_page';
  code?: string;
}) {
  if (useFixtures) {
    invalidateAdmin(['banks']);
    return { id: crypto.randomUUID(), code: payload.code ?? 'LOCAL' };
  }
  const data = await apiPostData<{ id: string; code: string }>('/api/banks', payload);
  invalidateAdmin(['banks']);
  return data;
}

export async function updateQuestionBank(
  id: string,
  payload: {
    name?: string;
    description?: string;
    presentation?: 'one_at_a_time' | 'all_on_page';
    status?: 'draft' | 'active' | 'completed' | 'archived';
  },
) {
  if (useFixtures) {
    invalidateAdmin(['banks']);
    return { id, ...payload };
  }
  const data = await apiPatchData(`/api/banks/${id}`, payload);
  invalidateAdmin(['banks']);
  return data;
}

export type BankQuestionOption = {
  id?: string;
  label: string;
  body: string;
  sortOrder?: number;
  isCorrect: boolean;
  imageUrl?: string | null;
};

export type BankQuestionItem = {
  id: string;
  code: string;
  type: string;
  question: string;
  points: number;
  isActive: boolean;
  version?: number;
  correctLabels?: string[];
  options: BankQuestionOption[];
  passageText?: string;
  passageSharedCount?: number;
  questionImageUrl?: string;
  referenceValue?: unknown;
  numericTolerance?: number;
};

export async function getQuestionBank(
  id: string,
  signal?: AbortSignal,
): Promise<QuestionBank & { items: BankQuestionItem[] }> {
  if (useFixtures) {
    const rows = [...(await getQuestionBanks('assessment')), ...(await getQuestionBanks('quiz'))];
    const found = rows.find((b) => b.id === id);
    if (!found) throw new Error('Question bank not found');
    return { ...found, items: [] };
  }
  const row = await apiGetData<ApiBankRow & { items?: BankQuestionItem[] }>(`/api/banks/${id}`, {
    signal,
  });
  return {
    ...mapBankFromApi(row),
    items: (row.items ?? []).map((item) => ({
      ...item,
      code: item.code ?? '',
      isActive: item.isActive !== false,
      options: (item.options ?? []).map((o) => ({
        ...o,
        isCorrect: Boolean(o.isCorrect),
        imageUrl: o.imageUrl ?? null,
      })),
      correctLabels: item.correctLabels ?? [],
      passageText: item.passageText,
      questionImageUrl: item.questionImageUrl,
      referenceValue: item.referenceValue,
      numericTolerance: item.numericTolerance,
    })),
  };
}

export async function addBankQuestion(
  bankId: string,
  payload: {
    type: string;
    question: string;
    points?: number;
    options?: {
      label: string;
      body: string;
      isCorrect: boolean;
      imageUrl?: string | null;
    }[];
    answerKey?: Record<string, unknown>;
  },
) {
  if (useFixtures) return { id: crypto.randomUUID() };
  return apiPostData(`/api/banks/${bankId}/questions`, payload);
}

export async function updateBankQuestion(
  bankId: string,
  questionId: string,
  payload: {
    type?: string;
    question?: string;
    points?: number;
    options?: {
      label: string;
      body: string;
      isCorrect: boolean;
      imageUrl?: string | null;
    }[];
    answerKey?: Record<string, unknown>;
    isActive?: boolean;
  },
) {
  if (useFixtures) return { id: questionId, ...payload };
  return apiPatchData(`/api/banks/${bankId}/questions/${questionId}`, payload);
}

/** Bulk activate or deactivate questions in a bank. */
export async function setBankQuestionsActive(
  bankId: string,
  ids: string[],
  isActive: boolean,
): Promise<{ updated: number }> {
  if (useFixtures) {
    invalidateAdmin(['banks']);
    return { updated: ids.length };
  }
  const data = await apiPostData<{ updated: number }>(
    `/api/banks/${bankId}/questions/bulk-status`,
    {
      ids,
      isActive,
    },
  );
  invalidateAdmin(['banks']);
  return data;
}

/** Hard-delete one bank question (blocked when attempt responses exist). */
export async function deleteBankQuestion(bankId: string, questionId: string, password: string) {
  if (useFixtures) {
    invalidateAdmin(['banks']);
    return;
  }
  await apiRequest(`/api/banks/${bankId}/questions/${questionId}`, {
    method: 'DELETE',
    body: JSON.stringify({ password }),
  });
  invalidateAdmin(['banks']);
}

/** Hard-delete multiple bank questions (blocked when any have attempt responses). */
export async function deleteBankQuestions(
  bankId: string,
  ids: string[],
  password: string,
): Promise<{ deleted: number }> {
  if (useFixtures) {
    invalidateAdmin(['banks']);
    return { deleted: ids.length };
  }
  const data = await apiPostData<{ deleted: number }>(
    `/api/banks/${bankId}/questions/bulk-delete`,
    {
      ids,
      password,
    },
  );
  invalidateAdmin(['banks']);
  return data;
}

export type BankImportIssue = { row: number; message: string };

export type QuestionImportUpdate = {
  questionId: string;
  bankId: string;
  sheetRow: number;
  question: string;
  roundName?: string;
  changes: { field: string; before: string; after: string }[];
  payload: {
    type: string;
    question: string;
    points: number;
    options?: {
      label: string;
      body: string;
      isCorrect: boolean;
      imageUrl?: string | null;
    }[];
    answerKey?: Record<string, unknown>;
  };
};

export type BankImportResult = {
  created: number;
  issues: BankImportIssue[];
  updates?: QuestionImportUpdate[];
};

export async function importBankQuestions(bankId: string, file: File): Promise<BankImportResult> {
  assertXlsxImportFile(file);
  if (useFixtures) {
    return { created: 0, issues: [{ row: 0, message: 'Import is unavailable in fixture mode.' }] };
  }
  const form = new FormData();
  form.append('file', file);
  const data = await apiPostFormData<BankImportResult | { jobId: string; status: string }>(
    `/api/banks/${bankId}/import`,
    form,
    idempotencyHeaders(),
    { blocking: true, timeoutMs: 120_000 },
  );
  const { resolveImportResult } = await import('@/lib/jobs');
  const result = await resolveImportResult(data);
  invalidateAdmin(['banks']);
  return result;
}

export async function applyQuestionImportUpdates(updates: QuestionImportUpdate[]): Promise<number> {
  for (const update of updates) {
    await updateBankQuestion(update.bankId, update.questionId, update.payload);
  }
  invalidateAdmin(['banks', 'activities']);
  return updates.length;
}

export async function downloadBankQuestionsSample(bankId: string): Promise<void> {
  if (useFixtures) throw new Error('Sample download is unavailable in fixture mode.');
  await apiDownloadBlob(
    `/api/banks/${bankId}/questions/sample.xlsx`,
    'brainpulses-question-sample.xlsx',
  );
}

export type AssessmentImportPreview = {
  headers: string[];
  mapping: Record<string, string | null>;
  fields: { key: string; label: string }[];
  issues: BankImportIssue[];
  validCount: number;
  updateCount?: number;
  totalRows: number;
};

export type AssessmentImportResult = {
  imported: number;
  skipped: number;
  issues: BankImportIssue[];
  updates?: QuestionImportUpdate[];
};

export async function downloadAssessmentQuestionsSample(activityId: string): Promise<void> {
  if (useFixtures) throw new Error('Sample download is unavailable in fixture mode.');
  await apiDownloadBlob(
    `/api/activities/${activityId}/questions/sample.xlsx`,
    'brainpulses-assessment-questions-sample.xlsx',
  );
}

export async function previewAssessmentQuestionsImport(
  activityId: string,
  file: File,
  mapping?: Record<string, string | null>,
): Promise<AssessmentImportPreview> {
  assertXlsxImportFile(file);
  if (useFixtures) {
    return {
      headers: [],
      mapping: {},
      fields: [],
      issues: [{ row: 0, message: 'Import is unavailable in fixture mode.' }],
      validCount: 0,
      totalRows: 0,
    };
  }
  const form = new FormData();
  form.append('file', file);
  if (mapping) form.append('mapping', JSON.stringify(mapping));
  return apiPostFormData<AssessmentImportPreview>(
    `/api/activities/${activityId}/questions/import/preview`,
    form,
    undefined,
    { blocking: true },
  );
}

export async function confirmAssessmentQuestionsImport(
  activityId: string,
  file: File,
  mapping?: Record<string, string | null>,
): Promise<AssessmentImportResult> {
  assertXlsxImportFile(file);
  if (useFixtures) {
    return { imported: 0, skipped: 0, issues: [{ row: 0, message: 'Import unavailable.' }] };
  }
  const form = new FormData();
  form.append('file', file);
  if (mapping) form.append('mapping', JSON.stringify(mapping));
  const data = await apiPostFormData<AssessmentImportResult>(
    `/api/activities/${activityId}/questions/import`,
    form,
    idempotencyHeaders(),
    { blocking: true, timeoutMs: 120_000 },
  );
  invalidateAdmin(['activities', 'banks']);
  return data;
}

export async function exportBankQuestions(bankId: string, format: 'xlsx' = 'xlsx'): Promise<void> {
  if (useFixtures) throw new Error('Export is unavailable in fixture mode.');
  await apiDownloadBlob(
    `/api/banks/${bankId}/questions/export.${format}`,
    `brainpulses-question-export.${format}`,
    { blocking: true, timeoutMs: 120_000 },
  );
}

export async function createManualRegistration(
  payload:
    | {
        activityId: string;
        firstName: string;
        lastName: string;
        email: string;
        phone: string;
      }
    | {
        activityId: string;
        formId: string;
        answers: Record<string, string | string[] | boolean>;
        sendEmail?: boolean;
      },
) {
  const name =
    'formId' in payload ? 'Participant' : `${payload.firstName} ${payload.lastName}`.trim();
  if (useFixtures) {
    invalidateAdmin(['registrations', 'participants', 'activities', 'dashboard']);
    return {
      participantId: crypto.randomUUID(),
      code: 'BP00000000',
      name,
      activity: '',
    };
  }
  const data = await apiPostData<{
    participantId: string;
    code: string;
    name: string;
    activity: string;
  }>('/api/registrations/manual', payload, idempotencyHeaders());
  invalidateAdmin(['registrations', 'participants', 'activities', 'dashboard']);
  return data;
}

export async function unassignRegistrations(activityId: string, participantIds: string[]) {
  if (useFixtures) {
    invalidateAdmin(['registrations', 'activities']);
    return [];
  }
  const data = await apiPostData(
    '/api/registrations/unassign',
    { activityId, participantIds },
    idempotencyHeaders(),
  );
  invalidateAdmin(['registrations', 'activities']);
  return data;
}

export async function publishResult(resultId: string, idempotencyKey?: string) {
  if (useFixtures) {
    invalidateAdmin(['results', 'dashboard']);
    return { id: resultId };
  }
  const data = await apiPostData(
    `/api/results/${resultId}/publish`,
    undefined,
    idempotencyHeaders(idempotencyKey),
  );
  invalidateAdmin(['results', 'dashboard']);
  return data;
}

export async function regradeResult(resultId: string, score: number, reason: string) {
  if (useFixtures) return { id: resultId };
  return apiPostData(`/api/results/${resultId}/regrade`, { score, reason });
}

export async function deleteResult(resultId: string, password: string) {
  if (useFixtures) {
    invalidateAdmin(['results', 'resultsSummary', 'registrations', 'dashboard']);
    return { id: resultId, deleted: true as const };
  }
  const data = await apiRequest<{ data: { id: string; deleted: true } }>(
    `/api/results/${resultId}`,
    {
      method: 'DELETE',
      body: JSON.stringify({ password }),
    },
  );
  invalidateAdmin(['results', 'resultsSummary', 'registrations', 'dashboard']);
  return data.data;
}

/** Deletes an attempt of any status (including in_progress). */
export async function deleteAttempt(
  attemptId: string,
  password: string,
  scope: 'one' | 'round' = 'round',
) {
  if (useFixtures) {
    invalidateAdmin(['results', 'resultsSummary', 'registrations', 'dashboard']);
    return { id: attemptId, deleted: true as const };
  }
  const data = await apiRequest<{ data: { id: string; deleted: true } }>(
    `/api/admin/attempts/${attemptId}`,
    { method: 'DELETE', body: JSON.stringify({ password, scope }) },
  );
  invalidateAdmin(['results', 'resultsSummary', 'registrations', 'dashboard']);
  return data.data;
}

export async function getResult(id: string, signal?: AbortSignal): Promise<ResultDetail> {
  if (useFixtures) {
    const rows = [...(await getResults('assessment')), ...(await getResults('quiz'))];
    const found = rows.find((r) => r.id === id);
    if (!found) throw new Error('Result not found');
    return found;
  }
  const row = await apiGetData<
    Parameters<typeof mapResultFromApi>[0] & {
      revisions?: { id: string; score: number; maxScore: number; percent: number }[];
    }
  >(`/api/results/${id}`, { signal });
  return { ...mapResultFromApi(row), revisions: row.revisions };
}

export async function getRegistration(
  kind: ActivityKind,
  registrationId: string,
  signal?: AbortSignal,
) {
  const rows = await getRegistrations(kind, signal);
  const found = rows.find((r) => r.registrationId === registrationId);
  if (!found) throw new Error('Registration not found');
  return found;
}

export type StaffAuditChange = { before: unknown; after: unknown };

export type StaffAuditRow = {
  id: string;
  actorUserId: string;
  actorName: string;
  actorEmail: string;
  actorRole: string;
  action: string;
  targetType: string;
  targetId: string | null;
  summary: string;
  changes: Record<string, StaffAuditChange>;
  reversible: boolean;
  reason: string | null;
  createdAt: string;
  rollbackAvailable?: boolean;
  rollbackBlock?: string | null;
};

export type StaffAuditQuery = {
  page?: number;
  limit?: number;
  q?: string;
  actorUserId?: string;
  action?: string;
  targetType?: string;
  reversible?: '' | 'true' | 'false';
  from?: string;
  to?: string;
};

function staffAuditParams(query: StaffAuditQuery) {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(query)) {
    if (value !== undefined && value !== '') params.set(key, String(value));
  }
  return params;
}

export async function getStaffAudit(query: StaffAuditQuery, signal?: AbortSignal) {
  const params = staffAuditParams(query);
  return apiRequest<{
    data: StaffAuditRow[];
    page: { page: number; limit: number; total: number; pageCount: number };
  }>(`/api/staff-audit?${params.toString()}`, signal ? { signal } : undefined);
}

export async function getStaffAuditEvent(id: string, signal?: AbortSignal) {
  return apiGetData<StaffAuditRow>(`/api/staff-audit/${id}`, { signal });
}

export async function exportStaffAudit(
  format: 'csv' | 'xlsx' | 'pdf' | 'json' | 'xml' | 'html' | 'md',
  query: StaffAuditQuery,
) {
  const params = staffAuditParams(query);
  params.set('format', format);
  const extension = format === 'xlsx' ? 'xlsx' : format;
  await apiDownloadBlob(`/api/staff-audit/export?${params.toString()}`, `staff-audit.${extension}`);
}

export async function rollbackStaffAudit(id: string, confirmation: string) {
  return apiPostData<{ rolledBack: boolean }>(`/api/staff-audit/${id}/rollback`, { confirmation });
}
