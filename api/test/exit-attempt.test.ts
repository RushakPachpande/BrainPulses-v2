import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { leaveReturnsAttempt, parseQuizSettings } from '../src/lib/quiz-settings.js';
import { parseRoundSettings, defaultRoundSettings } from '../src/lib/round-settings.js';
import { roundAttemptCount } from '../src/lib/round-unlock.js';

describe('exit attempt return', () => {
  it('uses the attempt when the setting is omitted', () => {
    assert.equal(parseQuizSettings(null).discardUsesAttempt, true);
    assert.equal(
      parseQuizSettings({ quiz: { onExit: 'discard_attempt' } }).discardUsesAttempt,
      true,
    );
    assert.equal(parseRoundSettings({}).discardUsesAttempt, true);
    assert.equal(
      leaveReturnsAttempt({ onExit: 'discard_attempt', discardUsesAttempt: true }),
      false,
    );
  });

  it('gives the attempt back only when discard is on and the switch is off', () => {
    const quiz = parseQuizSettings({
      quiz: { onExit: 'discard_attempt', discardUsesAttempt: false },
    });
    assert.equal(quiz.discardUsesAttempt, false);
    assert.equal(leaveReturnsAttempt(quiz), true);

    const round = parseRoundSettings({
      settings: { discardUsesAttempt: false, onExit: 'discard_attempt' },
    });
    assert.equal(round.discardUsesAttempt, false);
    assert.equal(leaveReturnsAttempt(round), true);

    assert.equal(leaveReturnsAttempt({ onExit: 'keep_timer', discardUsesAttempt: false }), false);
  });

  it('still counts an abandoned attempt when leaving uses the attempt', () => {
    assert.equal(defaultRoundSettings.discardUsesAttempt, true);
    assert.equal(
      roundAttemptCount([{ id: 'a1', status: 'abandoned', roundId: 'r1', result: null }], 'r1'),
      1,
    );
  });
});
