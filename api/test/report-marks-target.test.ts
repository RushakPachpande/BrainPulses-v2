import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { AppError } from '../src/lib/errors.js';
import {
  assertMarksMatchTarget,
  type MarksAttempt,
  type MarksTarget,
  type ParsedMark,
} from '../src/lib/report-marks-import.js';

function mark(
  overrides: Partial<ParsedMark> & Pick<ParsedMark, 'attemptId' | 'sheetName'>,
): ParsedMark {
  return {
    questionVersionId: 'version-1',
    awarded: 1,
    q: 1,
    activityId: 'quiz-a',
    roundId: null,
    ...overrides,
  };
}

function attempt(overrides: Partial<MarksAttempt> & Pick<MarksAttempt, 'id'>): MarksAttempt {
  return {
    activityId: 'quiz-a',
    activityName: 'Weekly',
    kind: 'quiz',
    roundId: null,
    roundName: null,
    ...overrides,
  };
}

const quiz: MarksTarget = {
  kind: 'quiz',
  activityId: 'quiz-a',
  activityName: 'Weekly',
  rounds: [],
};

const assessment: MarksTarget = {
  kind: 'assessment',
  activityId: 'assess-a',
  activityName: 'Grade 6',
  rounds: [
    { id: 'english', name: 'English' },
    { id: 'maths', name: 'Mathematics' },
  ],
};

function rejection(run: () => void): string {
  try {
    run();
  } catch (error) {
    assert.ok(error instanceof AppError);
    assert.equal(error.status, 400);
    return error.message;
  }
  assert.fail('expected the import to be rejected');
}

describe('import marks target', () => {
  it('accepts a file whose attempts all belong to the chosen quiz', () => {
    assert.doesNotThrow(() =>
      assertMarksMatchTarget([mark({ attemptId: 'a1', sheetName: 'Weekly' })], quiz, [
        attempt({ id: 'a1' }),
      ]),
    );
  });

  it('accepts an assessment file that includes only some of its rounds', () => {
    assert.doesNotThrow(() =>
      assertMarksMatchTarget(
        [
          mark({
            attemptId: 'a1',
            sheetName: 'English',
            activityId: 'assess-a',
            roundId: 'english',
          }),
        ],
        assessment,
        [
          attempt({
            id: 'a1',
            activityId: 'assess-a',
            activityName: 'Grade 6',
            kind: 'assessment',
            roundId: 'english',
            roundName: 'English',
          }),
        ],
      ),
    );
  });

  it('rejects a second quiz in the same file and does not apply marks', () => {
    const message = rejection(() =>
      assertMarksMatchTarget(
        [
          mark({ attemptId: 'a1', sheetName: 'Weekly' }),
          mark({ attemptId: 'a2', sheetName: 'Final', activityId: 'quiz-b' }),
        ],
        quiz,
        [attempt({ id: 'a1' }), attempt({ id: 'a2', activityId: 'quiz-b', activityName: 'Final' })],
      ),
    );
    assert.match(message, /Final/);
    assert.match(message, /Choose that quiz/);
  });

  it('rejects a quiz file sent to an assessment', () => {
    const message = rejection(() =>
      assertMarksMatchTarget(
        [mark({ attemptId: 'a1', sheetName: 'Weekly', activityId: 'quiz-a', roundId: null })],
        assessment,
        [attempt({ id: 'a1', activityName: 'Weekly' })],
      ),
    );
    assert.match(message, /Weekly/);
    assert.match(message, /Quiz reports/);
  });

  it('rejects a round that is not part of the chosen assessment', () => {
    const message = rejection(() =>
      assertMarksMatchTarget(
        [
          mark({
            attemptId: 'a1',
            sheetName: 'Science',
            activityId: 'assess-a',
            roundId: 'science',
          }),
        ],
        assessment,
        [
          attempt({
            id: 'a1',
            activityId: 'assess-a',
            activityName: 'Grade 6',
            kind: 'assessment',
            roundId: 'science',
            roundName: 'Science',
          }),
        ],
      ),
    );
    assert.match(message, /Science/);
    assert.match(message, /Grade 6/);
  });

  it('rejects one sheet that mixes two rounds', () => {
    const message = rejection(() =>
      assertMarksMatchTarget(
        [
          mark({
            attemptId: 'a1',
            sheetName: 'Mixed',
            activityId: 'assess-a',
            roundId: 'english',
          }),
          mark({
            attemptId: 'a2',
            sheetName: 'Mixed',
            activityId: 'assess-a',
            roundId: 'maths',
          }),
        ],
        assessment,
        [
          attempt({
            id: 'a1',
            activityId: 'assess-a',
            activityName: 'Grade 6',
            kind: 'assessment',
            roundId: 'english',
            roundName: 'English',
          }),
          attempt({
            id: 'a2',
            activityId: 'assess-a',
            activityName: 'Grade 6',
            kind: 'assessment',
            roundId: 'maths',
            roundName: 'Mathematics',
          }),
        ],
      ),
    );
    assert.match(message, /mixes more than one round/);
  });

  it('accepts an older file that has no activity id when the attempts match', () => {
    assert.doesNotThrow(() =>
      assertMarksMatchTarget(
        [mark({ attemptId: 'a1', sheetName: 'Weekly', activityId: null, roundId: null })],
        quiz,
        [attempt({ id: 'a1' })],
      ),
    );
  });

  it('rejects a stamped activity that does not match the attempt', () => {
    const message = rejection(() =>
      assertMarksMatchTarget(
        [mark({ attemptId: 'a1', sheetName: 'Weekly', activityId: 'quiz-b' })],
        quiz,
        [attempt({ id: 'a1' })],
      ),
    );
    assert.match(message, /does not match the downloaded activity or round/);
  });
});
