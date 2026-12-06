import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { filesMatching, parseTestArgs } from '../../scripts/run-tests.mjs';

describe('test runner filter', () => {
  it('keeps a split name pattern as one filter and does not treat the rest as files', () => {
    const parsed = parseTestArgs(['--name', 'alpha', 'beta']);
    assert.deepEqual(parsed.patterns, ['alpha beta']);
    assert.deepEqual(parsed.files, []);
  });

  it('stops the pattern at a test file path', () => {
    const parsed = parseTestArgs(['--name', 'alpha', 'test/mail.test.ts']);
    assert.deepEqual(parsed.patterns, ['alpha']);
    assert.deepEqual(parsed.files, ['test/mail.test.ts']);
  });

  it('selects only files whose text or path matches', () => {
    const chosen = filesMatching(
      [
        { path: 'test/mail.test.ts', text: "describe('alpha beta and templates'" },
        { path: 'test/attempts.test.ts', text: "describe('attempts'" },
      ],
      ['alpha beta'],
    );
    assert.deepEqual(chosen, ['test/mail.test.ts']);
  });

  it('matches nothing instead of every file when the pattern is absent', () => {
    const chosen = filesMatching(
      [
        { path: 'test/mail.test.ts', text: 'alpha' },
        { path: 'test/attempts.test.ts', text: 'attempts' },
      ],
      ['not-a-suite'],
    );
    assert.deepEqual(chosen, []);
  });
});
