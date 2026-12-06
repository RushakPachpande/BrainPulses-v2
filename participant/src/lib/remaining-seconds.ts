type ClockAttempt = {
  serverNow?: string;
  deadlineAt: string;
  startedAt: string;
  durationMode?: 'overall' | 'per_question';
  perQuestionSeconds?: number | null;
};

/**
 * Seconds left from the server clock.
 * Never higher than the attempt window, so a slow client clock cannot show 61:00 for a 60 minute paper.
 */
export function remainingSeconds(
  attempt: ClockAttempt,
  offsetMs: number,
  now = Date.now(),
): number {
  const deadline = new Date(attempt.deadlineAt).getTime();
  if (!Number.isFinite(deadline)) return 0;
  const synced = now + offsetMs;
  const raw = Math.ceil((deadline - synced) / 1000);
  const perQuestion =
    attempt.durationMode === 'per_question' &&
    typeof attempt.perQuestionSeconds === 'number' &&
    attempt.perQuestionSeconds > 0
      ? attempt.perQuestionSeconds
      : null;
  const started = new Date(attempt.startedAt).getTime();
  const window = perQuestion ?? Math.max(0, Math.round((deadline - started) / 1000));
  if (!Number.isFinite(raw)) return 0;
  return Math.max(0, Math.min(window, raw));
}

/** Client clock minus server clock, from the moment the payload was received. */
export function clockOffsetMs(serverNow: string | undefined, receivedAt: number): number {
  if (!serverNow) return 0;
  const server = new Date(serverNow).getTime();
  if (!Number.isFinite(server)) return 0;
  return server - receivedAt;
}
