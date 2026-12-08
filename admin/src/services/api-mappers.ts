import {
  formatAdminDate,
  formatAdminDateTime,
  formatAdminTime,
  formatRelativeTime,
} from '@/lib/format-datetime';
import type {
  Activity,
  AdminUser,
  DashboardData,
  QuestionBank,
  RegistrationRow,
  ResultRow,
  Participant,
} from './types';

function formatAccessLevel(level: string): string {
  const map: Record<string, string> = {
    full: 'Full',
    edit: 'Edit',
    view: 'View only',
    none: 'None',
  };
  return map[level] ?? level;
}

function formatPresentation(value: string): string {
  const map: Record<string, string> = {
    one_at_a_time: 'One at a time',
    all_on_page: 'All on one page',
  };
  return map[value] ?? value.replaceAll('_', ' ');
}

function formatAttemptStatus(value: string): string {
  const normalized = value.trim().toLowerCase().replaceAll(' ', '_').replaceAll('-', '_');
  const map: Record<string, string> = {
    not_started: 'Not Started',
    notstarted: 'Not Started',
    in_progress: 'In Progress',
    inprogress: 'In Progress',
    submitted: 'Completed',
    auto_submitted: 'Completed',
    autosubmitted: 'Completed',
  };
  return map[normalized] ?? value;
}

function formatAssignment(value: string): string {
  if (value === 'Unassigned' || value === 'unassigned') return 'Pending';
  if (value === 'Assigned' || value === 'assigned') return 'Assigned';
  return value;
}

export function mapParticipantFromApi(row: {
  id: string;
  code: string;
  name: string;
  email: string;
  phone: string | null;
  course: string | null;
  city: string | null;
  cohort?: string | null;
  status: string;
  registered: string | Date;
  activities: number;
  lastLoginAt: string | Date | null;
}): Participant {
  return {
    id: row.id,
    code: row.code,
    name: row.name,
    email: row.email,
    phone: row.phone ?? '—',
    registered: formatAdminDate(row.registered),
    activities: row.activities,
    status: row.status,
    lastLogin: formatAdminDateTime(row.lastLoginAt),
    course: row.course ?? '—',
    city: row.city ?? '—',
    cohort: row.cohort ?? '—',
  };
}

export function mapUserFromApi(row: {
  id: string;
  userId?: string;
  name: string;
  email: string;
  role: string;
  assessmentAccess: string;
  quizAccess: string;
  status: string;
  lastLoginAt: string | Date | null;
}): AdminUser {
  return {
    id: row.id,
    userId: row.userId,
    name: row.name,
    email: row.email,
    role: row.role,
    assessmentAccess: formatAccessLevel(row.assessmentAccess),
    quizAccess: formatAccessLevel(row.quizAccess),
    status: row.status,
    lastLogin: formatAdminDateTime(row.lastLoginAt),
  };
}

export function mapActivityFromApi(
  row: {
    id: string;
    code?: string;
    name: string;
    subtitle: string | null;
    status: string;
    registered: number;
    sponsor?: { name: string } | null;
    contest?: { name: string } | null;
    startsAt: string | Date | null;
    endsAt: string | Date | null;
  },
  index: number,
): Activity {
  return {
    id: row.id,
    name: row.name,
    subtitle: row.subtitle ?? '',
    iconTone: index % 6,
    status: row.status,
    registered: row.registered,
    sponsorName: row.sponsor?.name?.trim() ?? '',
    contestName: row.contest?.name?.trim() ?? '',
    start: formatAdminDate(row.startsAt),
    end: formatAdminDate(row.endsAt),
    startTime: formatAdminTime(row.startsAt),
    endTime: formatAdminTime(row.endsAt),
  };
}

export function mapBankFromApi(row: {
  id: string;
  name: string;
  description: string | null;
  questions: number;
  types: string;
  presentation: string;
  updatedAt: string | Date;
  usedIn: number;
  status: string;
}): QuestionBank {
  return {
    id: row.id,
    name: row.name,
    description: row.description ?? '',
    questions: row.questions,
    types: row.types || '—',
    presentation: formatPresentation(row.presentation),
    updated: formatAdminDate(row.updatedAt),
    usedIn: row.usedIn,
    status: row.status,
  };
}

export function mapRegistrationFromApi(row: {
  id: string;
  participantId: string;
  activityId: string;
  code: string;
  name: string;
  email: string;
  phone: string | null;
  city: string | null;
  course: string | null;
  activity: string;
  assignment: string;
  attempt: string;
  attemptId?: string | null;
  resultId?: string | null;
  registered: string | Date;
}): RegistrationRow {
  return {
    id: row.code,
    registrationId: row.id,
    participantId: row.participantId,
    activityId: row.activityId,
    name: row.name,
    email: row.email,
    phone: row.phone ?? '—',
    registered: formatAdminDate(row.registered),
    activity: row.activity,
    assignment: formatAssignment(row.assignment),
    attempt: formatAttemptStatus(row.attempt),
    attemptId: row.attemptId ?? null,
    resultId: row.resultId ?? null,
    city: row.city ?? '—',
    course: row.course ?? '—',
  };
}

export function mapResultFromApi(row: {
  id: string;
  participant: string;
  activity: string;
  attemptId: string;
  percent: number;
  score?: number;
  maxScore?: number;
  submitted: string | Date;
  status: string;
  releaseStatus?: string;
  activityKind?: string;
  participantCode?: string;
  activityId?: string;
  participantId?: string;
  disqualified?: boolean;
}): ResultRow {
  const percent = Math.round(row.percent);
  const score = row.score != null ? row.score : percent;
  return {
    id: row.id,
    participant: row.participant,
    activity: row.activity,
    attempt: '#1',
    score,
    submitted: formatAdminDateTime(row.submitted),
    status: row.status,
    releaseStatus: row.releaseStatus,
    maxScore: row.maxScore,
    percent,
    activityKind: row.activityKind,
    participantCode: row.participantCode,
    attemptId: row.attemptId,
    activityId: row.activityId,
    participantId: row.participantId,
    disqualified: row.disqualified,
  };
}

export function mapDashboardFromApi(summary: {
  kpis: { label: string; value: number }[];
  charts: { title: string; values: number[]; labels?: string[]; scaleMax?: number }[];
  activity: { id?: string; text: string; at: string | Date }[];
}): DashboardData {
  const chartStyle: Record<string, { color: string; caption: string }> = {
    'Registrations (monthly)': {
      color: 'var(--primary)',
      caption: 'Registrations over recent months.',
    },
    'Assessment performance (avg %)': {
      color: '#7c3aed',
      caption: 'Average assessment score.',
    },
    'Quiz performance (avg %)': {
      color: '#16a34a',
      caption: 'Average quiz score.',
    },
  };
  return {
    kpis: summary.kpis.map((kpi, index) => [
      kpi.label,
      kpi.value.toLocaleString('en-IN'),
      '',
      index,
    ]) as DashboardData['kpis'],
    charts: summary.charts.map((chart) => {
      const values = chart.values.length ? chart.values : [0];
      const labels =
        chart.labels && chart.labels.length === values.length ? [...chart.labels] : undefined;
      return {
        title: chart.title,
        values,
        ...(labels ? { labels } : {}),
        ...(chart.scaleMax != null ? { scaleMax: chart.scaleMax } : {}),
        color: chartStyle[chart.title]?.color ?? 'var(--primary)',
        caption: chartStyle[chart.title]?.caption ?? '',
      };
    }),
    activity: summary.activity.map((item, index) => [
      item.id ?? `activity-${index}`,
      item.text,
      formatRelativeTime(item.at),
    ]) as DashboardData['activity'],
  };
}

export function buildReportSummaryFromResults(rows: ResultRow[]) {
  const attempted = rows.length;
  const completed = rows.filter((r) => r.status === 'Passed' || r.status === 'Failed').length;
  const avg =
    attempted === 0
      ? 0
      : Math.round(rows.reduce((sum, r) => sum + (r.percent ?? r.score), 0) / attempted);
  return [
    ['Registered', String(attempted), '', 0],
    ['Assigned', String(attempted), '', 1],
    ['Attempted', String(attempted), '', 2],
    ['Completed', String(completed), '', 3],
    ['Average Score', `${avg}%`, '', 4],
  ] as const;
}
