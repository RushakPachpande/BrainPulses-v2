import { describe, expect, it } from 'vitest';
import { clockOffsetMs, remainingSeconds } from './remaining-seconds';

const started = '2026-12-06T04:00:00.000Z';
const deadline = '2026-12-06T05:00:00.000Z';

describe('remainingSeconds', () => {
  it('opens a 60 minute paper at 60:00', () => {
    const now = new Date(started).getTime();
    const seconds = remainingSeconds(
      { serverNow: started, deadlineAt: deadline, startedAt: started },
      0,
      now,
    );
    expect(seconds).toBe(3600);
  });

  it('does not grow when the client clock is a minute behind', () => {
    const now = new Date(started).getTime() - 60_000;
    const seconds = remainingSeconds(
      { serverNow: started, deadlineAt: deadline, startedAt: started },
      clockOffsetMs(started, now),
      now,
    );
    expect(seconds).toBe(3600);
  });

  it('caps a stale local clock that has no server offset', () => {
    const now = new Date(started).getTime() - 60_000;
    const seconds = remainingSeconds({ deadlineAt: deadline, startedAt: started }, 0, now);
    expect(seconds).toBe(3600);
  });

  it('counts down from the deadline rather than a drifted tick', () => {
    const now = new Date(started).getTime() + 90_000;
    const seconds = remainingSeconds(
      { serverNow: started, deadlineAt: deadline, startedAt: started },
      0,
      now,
    );
    expect(seconds).toBe(3510);
  });
});
