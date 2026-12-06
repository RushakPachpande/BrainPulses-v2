export type ReleaseTone = 'ok' | 'wn' | 'gy';

export type ReleaseSummary = {
  label: string;
  tone: ReleaseTone;
  /** Round to open, or the quiz id when the item is a quiz. */
  targetId: string | null;
};

export type ScoreReleaseFields = {
  id: string;
  scoreRelease: 'after_submit' | 'after_publish';
  resultsPublishedAt: string | null;
  withheldCount: number;
};

export type AttemptCountRow = {
  activityId: string;
  roundId?: string;
  attemptStatus: 'completed' | 'in_progress' | 'not_started';
  percent: number | null;
  result: 'pass' | 'fail' | null;
};

export type ParticipantCounts = {
  registered: number;
  completed: number;
  notStarted: number;
  averageScore: number | null;
  passRate: number | null;
};

export type OverviewPage = {
  page: number;
  pageSize: number;
  total: number;
  pageCount: number;
};

export type OverviewQuery = {
  q: string;
  activityStatus: Array<'active' | 'expired' | 'inactive'>;
  activityId?: string;
  page: number;
  pageSize: number;
};

export function roundNeedsPublish(round: ScoreReleaseFields) {
  if (round.scoreRelease === 'after_publish') {
    return !round.resultsPublishedAt || round.withheldCount > 0;
  }
  return round.withheldCount > 0;
}

export function releaseSummary(
  items: ScoreReleaseFields[],
  emptyLabel = 'No rounds',
): ReleaseSummary {
  if (items.length === 0) return { label: emptyLabel, tone: 'gy', targetId: null };
  const held = items.filter(
    (item) => item.scoreRelease === 'after_publish' && !item.resultsPublishedAt,
  );
  if (held.length === 1) return { label: 'Held', tone: 'wn', targetId: held[0]!.id };
  if (held.length > 1) {
    return { label: `${held.length} rounds held`, tone: 'wn', targetId: held[0]!.id };
  }
  const waiting = items.filter((item) => item.withheldCount > 0);
  const waitingCount = waiting.reduce((sum, item) => sum + item.withheldCount, 0);
  if (waitingCount === 1) {
    return { label: '1 new attempt waiting', tone: 'wn', targetId: waiting[0]!.id };
  }
  if (waitingCount > 1) {
    return {
      label: `${waitingCount} new attempts waiting`,
      tone: 'wn',
      targetId: waiting[0]!.id,
    };
  }
  return { label: 'Scores visible', tone: 'ok', targetId: items[0]!.id };
}

export function summarizeAttemptRows(rows: AttemptCountRow[]): ParticipantCounts {
  const completed = rows.filter((row) => row.attemptStatus === 'completed');
  const scored = completed.filter((row) => row.percent != null);
  return {
    registered: rows.length,
    completed: completed.length,
    notStarted: rows.filter((row) => row.attemptStatus === 'not_started').length,
    averageScore:
      scored.length === 0
        ? null
        : Math.round(scored.reduce((sum, row) => sum + (row.percent ?? 0), 0) / scored.length),
    passRate:
      completed.length === 0
        ? null
        : Math.round(
            (completed.filter((row) => row.result === 'pass').length / completed.length) * 100,
          ),
  };
}

type ActivityStatus = 'active' | 'expired' | 'inactive' | 'other';

export type AssessmentOverviewRound = ScoreReleaseFields & {
  name: string;
  sortOrder: number;
} & ParticipantCounts;

export type AssessmentOverviewActivity = {
  id: string;
  name: string;
  activityStatus: ActivityStatus;
  displayStatus: string;
  roundCount: number;
  rounds: AssessmentOverviewRound[];
  release: ReleaseSummary;
} & ParticipantCounts;

export type AssessmentOverviewInput = {
  id: string;
  name: string;
  activityStatus: ActivityStatus;
  displayStatus: string;
  rounds: Array<Omit<AssessmentOverviewRound, keyof ParticipantCounts>>;
};

export type QuizOverviewActivity = {
  id: string;
  name: string;
  contestName: string | null;
  activityStatus: ActivityStatus;
  displayStatus: string;
  scoreRelease: ScoreReleaseFields['scoreRelease'];
  resultsPublishedAt: string | null;
  withheldCount: number;
  release: ReleaseSummary;
} & ParticipantCounts;

export type QuizOverviewInput = Omit<QuizOverviewActivity, keyof ParticipantCounts | 'release'>;

export type OverviewSummary = {
  total: number;
  active: number;
  waitingToPublish: number;
};

function pageOf<T>(items: T[], page: number, pageSize: number) {
  const pageCount = Math.max(1, Math.ceil(items.length / pageSize));
  const current = Math.min(page, pageCount);
  const start = (current - 1) * pageSize;
  return {
    items: items.slice(start, start + pageSize),
    page: { page: current, pageSize, total: items.length, pageCount } satisfies OverviewPage,
  };
}

function matchesQuery(
  activity: { name: string; activityStatus: ActivityStatus },
  query: OverviewQuery,
) {
  const q = query.q.trim().toLowerCase();
  if (q && !activity.name.toLowerCase().includes(q)) return false;
  if (query.activityStatus.length === 0) return true;
  if (activity.activityStatus === 'other') return false;
  return query.activityStatus.includes(activity.activityStatus);
}

function summaryFor(
  activities: Array<{ activityStatus: ActivityStatus; waiting: number }>,
): OverviewSummary {
  return {
    total: activities.length,
    active: activities.filter((activity) => activity.activityStatus === 'active').length,
    waitingToPublish: activities.reduce((sum, activity) => sum + activity.waiting, 0),
  };
}

export function buildAssessmentOverview(
  activities: AssessmentOverviewInput[],
  rows: AttemptCountRow[],
  query: OverviewQuery,
) {
  const decorated = activities
    .map((activity) => {
      const activityRows = rows.filter((row) => row.activityId === activity.id);
      const rounds = [...activity.rounds]
        .sort((a, b) => a.sortOrder - b.sortOrder || a.name.localeCompare(b.name))
        .map((round) => ({
          ...round,
          ...summarizeAttemptRows(activityRows.filter((row) => row.roundId === round.id)),
        }));
      const waiting = rounds.filter((round) => roundNeedsPublish(round)).length;
      return {
        ...summarizeAttemptRows(activityRows),
        id: activity.id,
        name: activity.name,
        activityStatus: activity.activityStatus,
        displayStatus: activity.displayStatus,
        roundCount: rounds.length,
        rounds,
        release: releaseSummary(rounds),
        waiting,
      };
    })
    .sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }));

  if (query.activityId) {
    const one = decorated.find((activity) => activity.id === query.activityId) ?? null;
    return {
      activities: one ? [stripWaiting(one)] : [],
      summary: summaryFor(one ? [one] : []),
      page: { page: 1, pageSize: 1, total: one ? 1 : 0, pageCount: 1 },
    };
  }

  const filtered = decorated.filter((activity) => matchesQuery(activity, query));
  const paged = pageOf(filtered, query.page, query.pageSize);
  return {
    activities: paged.items.map(stripWaiting),
    summary: summaryFor(filtered),
    page: paged.page,
  };
}

export function buildQuizOverview(
  activities: QuizOverviewInput[],
  rows: AttemptCountRow[],
  query: OverviewQuery,
) {
  const decorated = activities
    .map((activity) => {
      const counts = summarizeAttemptRows(rows.filter((row) => row.activityId === activity.id));
      const release = releaseSummary(
        [
          {
            id: activity.id,
            scoreRelease: activity.scoreRelease,
            resultsPublishedAt: activity.resultsPublishedAt,
            withheldCount: activity.withheldCount,
          },
        ],
        'Scores visible',
      );
      const waiting = roundNeedsPublish({
        id: activity.id,
        scoreRelease: activity.scoreRelease,
        resultsPublishedAt: activity.resultsPublishedAt,
        withheldCount: activity.withheldCount,
      })
        ? 1
        : 0;
      return { ...activity, ...counts, release, waiting };
    })
    .sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }));

  if (query.activityId) {
    const one = decorated.find((activity) => activity.id === query.activityId) ?? null;
    return {
      activities: one ? [stripWaiting(one)] : [],
      summary: summaryFor(one ? [one] : []),
      page: { page: 1, pageSize: 1, total: one ? 1 : 0, pageCount: 1 },
    };
  }

  const filtered = decorated.filter((activity) => matchesQuery(activity, query));
  const paged = pageOf(filtered, query.page, query.pageSize);
  return {
    activities: paged.items.map(stripWaiting),
    summary: summaryFor(filtered),
    page: paged.page,
  };
}

function stripWaiting<T extends { waiting: number }>(activity: T): Omit<T, 'waiting'> {
  const { waiting: _waiting, ...rest } = activity;
  return rest;
}
