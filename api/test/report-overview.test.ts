import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  buildAssessmentOverview,
  buildQuizOverview,
  releaseSummary,
  type AssessmentOverviewInput,
  type AttemptCountRow,
  type QuizOverviewInput,
} from '../src/lib/report-overview.js';

const query = {
  q: '',
  activityStatus: [] as Array<'active' | 'expired' | 'inactive'>,
  page: 1,
  pageSize: 10 as const,
};

function activity(): AssessmentOverviewInput {
  return {
    id: 'assessment-1',
    name: 'Finals',
    activityStatus: 'active',
    displayStatus: 'Active',
    rounds: [
      {
        id: 'round-1',
        name: 'Round 1',
        sortOrder: 1,
        scoreRelease: 'after_publish',
        resultsPublishedAt: null,
        withheldCount: 0,
      },
      {
        id: 'round-2',
        name: 'Round 2',
        sortOrder: 2,
        scoreRelease: 'after_submit',
        resultsPublishedAt: null,
        withheldCount: 0,
      },
    ],
  };
}

describe('report overview', () => {
  it('counts participants per round and does not emit participant rows', () => {
    const rows: AttemptCountRow[] = [
      {
        activityId: 'assessment-1',
        roundId: 'round-1',
        attemptStatus: 'completed',
        percent: 80,
        result: 'pass',
      },
      {
        activityId: 'assessment-1',
        roundId: 'round-1',
        attemptStatus: 'not_started',
        percent: null,
        result: null,
      },
      {
        activityId: 'assessment-1',
        roundId: 'round-2',
        attemptStatus: 'not_started',
        percent: null,
        result: null,
      },
    ];
    const overview = buildAssessmentOverview([activity()], rows, query);
    assert.equal(overview.activities.length, 1);
    assert.equal(overview.activities[0]?.registered, 3);
    assert.equal(overview.activities[0]?.rounds[0]?.registered, 2);
    assert.equal(overview.activities[0]?.rounds[0]?.completed, 1);
    assert.equal(overview.activities[0]?.rounds[1]?.notStarted, 1);
    assert.equal('rows' in overview, false);
  });

  it('links a held round and counts rounds waiting to publish', () => {
    const overview = buildAssessmentOverview([activity()], [], query);
    assert.equal(overview.activities[0]?.release.label, 'Held');
    assert.equal(overview.activities[0]?.release.targetId, 'round-1');
    assert.equal(overview.summary.waitingToPublish, 1);
  });

  it('describes new attempts that are still hidden', () => {
    const summary = releaseSummary([
      {
        id: 'round-1',
        scoreRelease: 'after_publish',
        resultsPublishedAt: '2026-12-01T00:00:00.000Z',
        withheldCount: 2,
      },
    ]);
    assert.equal(summary.label, '2 new attempts waiting');
    assert.equal(summary.targetId, 'round-1');
  });

  it('filters the quiz index by name', () => {
    const quizzes: QuizOverviewInput[] = [
      {
        id: 'quiz-1',
        name: 'Algebra',
        contestName: null,
        activityStatus: 'active',
        displayStatus: 'Active',
        scoreRelease: 'after_submit',
        resultsPublishedAt: null,
        withheldCount: 0,
      },
      {
        id: 'quiz-2',
        name: 'Geometry',
        contestName: null,
        activityStatus: 'expired',
        displayStatus: 'Expired',
        scoreRelease: 'after_publish',
        resultsPublishedAt: null,
        withheldCount: 0,
      },
    ];
    const overview = buildQuizOverview(quizzes, [], { ...query, q: 'geo' });
    assert.deepEqual(
      overview.activities.map((item) => item.name),
      ['Geometry'],
    );
    assert.equal(overview.activities[0]?.release.label, 'Held');
    assert.equal(overview.summary.waitingToPublish, 1);
  });
});
