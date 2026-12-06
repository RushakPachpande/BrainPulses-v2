import { apiGetData, apiPostData, apiPostFormData } from '@/lib/api-client';
import type { QuizReportDetail } from '@/services/quiz-reports';

export type AssessmentActivityStatus = 'active' | 'expired' | 'inactive' | 'other';

export type AssessmentReportRow = {
  id: string;
  registrationId: string;
  roundId: string;
  roundName: string;
  roundOrder: number;
  registeredAt: string;
  code: string;
  name: string;
  email: string;
  phone: string | null;
  activityId: string;
  assessmentName: string;
  activityStatus: AssessmentActivityStatus;
  displayStatus: string;
  passMode: 'percent' | 'score';
  passingPercent: number | null;
  passingScore: number | null;
  passLinePercent: number | null;
  scoreRelease: 'after_submit' | 'after_publish';
  resultsPublishedAt: string | null;
  attemptStatus: 'completed' | 'in_progress' | 'not_started';
  attemptsStarted: number;
  attemptsAllowed: number | null;
  bestAttemptId: string | null;
  resultId: string | null;
  score: number | null;
  maxScore: number | null;
  percent: number | null;
  result: 'pass' | 'fail' | null;
  questionCount: number;
  correct: number | null;
  skipped: number | null;
  negative: number | null;
  timeTakenSeconds: number | null;
  submittedAt: string | null;
  autoSubmitted: boolean | null;
  autoSubmitReason: 'timer' | 'quiz_ended' | 'quiz_deactivated' | null;
};

export type AssessmentRoundOption = {
  id: string;
  name: string;
  activityId: string;
  assessmentName: string;
  sortOrder: number;
  scoreRelease: 'after_submit' | 'after_publish';
  resultsPublishedAt: string | null;
  withheldCount: number;
};

export type AssessmentReportPage = {
  rows: AssessmentReportRow[];
  summary: {
    registered: number;
    completed: number;
    notStarted: number;
    averageScore: number | null;
    passRate: number | null;
  };
  page: { page: number; pageSize: number; total: number; pageCount: number };
  options: {
    assessments: { id: string; name: string; activityStatus: AssessmentActivityStatus }[];
    rounds: AssessmentRoundOption[];
  };
};

const EMPTY: AssessmentReportPage = {
  rows: [],
  summary: { registered: 0, completed: 0, notStarted: 0, averageScore: null, passRate: null },
  page: { page: 1, pageSize: 10, total: 0, pageCount: 1 },
  options: { assessments: [], rounds: [] },
};

export type AssessmentOverviewRound = {
  id: string;
  name: string;
  sortOrder: number;
  scoreRelease: 'after_submit' | 'after_publish';
  resultsPublishedAt: string | null;
  withheldCount: number;
  registered: number;
  completed: number;
  notStarted: number;
  averageScore: number | null;
  passRate: number | null;
};

export type AssessmentOverviewActivity = {
  id: string;
  name: string;
  activityStatus: AssessmentActivityStatus | 'other';
  displayStatus: string;
  roundCount: number;
  registered: number;
  completed: number;
  notStarted: number;
  averageScore: number | null;
  passRate: number | null;
  rounds: AssessmentOverviewRound[];
  release: { label: string; tone: 'ok' | 'wn' | 'gy'; targetId: string | null };
};

export type AssessmentOverviewPage = {
  activities: AssessmentOverviewActivity[];
  summary: { total: number; active: number; waitingToPublish: number };
  page: { page: number; pageSize: number; total: number; pageCount: number };
};

export async function getAssessmentReportOverview(
  query: string,
  signal?: AbortSignal,
): Promise<AssessmentOverviewPage> {
  if (import.meta.env.DEV && import.meta.env.VITE_USE_FIXTURES === 'true') {
    return {
      activities: [],
      summary: { total: 0, active: 0, waitingToPublish: 0 },
      page: { page: 1, pageSize: 10, total: 0, pageCount: 1 },
    };
  }
  return apiGetData<AssessmentOverviewPage>(
    `/api/assessment-reports/overview${query ? `?${query}` : ''}`,
    { signal },
  );
}

export async function getAssessmentReport(
  query: string,
  signal?: AbortSignal,
): Promise<AssessmentReportPage> {
  if (import.meta.env.DEV && import.meta.env.VITE_USE_FIXTURES === 'true') return EMPTY;
  return apiGetData<AssessmentReportPage>(`/api/assessment-reports${query ? `?${query}` : ''}`, {
    signal,
  });
}

export async function getAssessmentReportDetail(
  registrationId: string,
  roundId: string,
  attemptId: string | null,
  signal?: AbortSignal,
): Promise<QuizReportDetail> {
  const params = new URLSearchParams({ roundId });
  if (attemptId) params.set('attemptId', attemptId);
  return apiGetData<QuizReportDetail>(
    `/api/assessment-reports/registrations/${registrationId}?${params.toString()}`,
    { signal },
  );
}

export function importAssessmentMarks(file: File, activityId: string) {
  const form = new FormData();
  form.set('file', file);
  form.set('activityId', activityId);
  return apiPostFormData<{ updated: number; unchanged: number }>(
    '/api/assessment-reports/import',
    form,
  );
}

export async function downloadAssessmentReport(query: string): Promise<void> {
  const { downloadQueuedExport } = await import('@/lib/jobs');
  await downloadQueuedExport(`/api/assessment-reports/export?${query}`, 'assessment-report.xlsx');
}

export async function publishRoundResults(roundId: string) {
  return apiPostData<{ resultsPublishedAt: string }>(
    `/api/assessment-reports/rounds/${roundId}/publish`,
    {},
  );
}

export async function unpublishRoundResults(roundId: string) {
  return apiPostData<{ resultsPublishedAt: string | null }>(
    `/api/assessment-reports/rounds/${roundId}/unpublish`,
    {},
  );
}
