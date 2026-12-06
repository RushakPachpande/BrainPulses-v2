import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { useNavigate, useParams, useSearchParams } from 'react-router';
import { AttemptQuestionBlock } from '../components/attempt-question-block';
import { PageLoader } from '../components/loading-overlay';
import { PassagePanel } from '../components/passage-panel';
import { QuestionOverviewPanel } from '../components/question-overview-panel';
import { passageQuestionRange } from '../lib/passage-range';
import { ThemeButton } from '../components/theme-button';
import { useLeaveGuard } from '../hooks/use-leave-guard';
import { ApiError } from '../lib/api-client';
import {
  answerFromResponse,
  isAnswered,
  type AnswerMap,
  type AttemptAnswerValue,
} from '../lib/attempt-answers';
import { timeRemaining } from '../lib/format';
import { clockOffsetMs, remainingSeconds } from '../lib/remaining-seconds';
import {
  abandonAttempt,
  advanceAttempt,
  clearSubmitIdempotencyKey,
  listActivities,
  resumeAttempt,
  saveAttempt,
  saveAttemptKeepalive,
  startAttempt,
  participantSignOut,
  submitAttempt,
  submitIdempotencyKeyFor,
} from '../services/api';
import type { AttemptPresentation, AttemptQuestion, AttemptState } from '../services/types';

export function AttemptPage({ mode }: { mode: 'resume' | 'start' }) {
  const { id = '' } = useParams();
  const [searchParams] = useSearchParams();
  const roundIdParam = searchParams.get('roundId') ?? undefined;
  const navigate = useNavigate();
  const [attempt, setAttempt] = useState<AttemptState | null>(null);
  const [questions, setQuestions] = useState<AttemptQuestion[]>([]);
  const [qIndex, setQIndex] = useState(0);
  const [answers, setAnswers] = useState<AnswerMap>({});
  const [marked, setMarked] = useState<number[]>([]);
  const [presentation, setPresentation] = useState<AttemptPresentation>('one_at_a_time');
  const [forwardOnly, setForwardOnly] = useState(false);
  const [showQuestionPanel, setShowQuestionPanel] = useState(true);
  const [maxVisitedIndex, setMaxVisitedIndex] = useState(0);
  const [seconds, setSeconds] = useState(0);
  const [confirm, setConfirm] = useState(false);
  /** Unanswered submit guard: overall count vs single last question. */
  const [submitUnansweredKind, setSubmitUnansweredKind] = useState<'overall' | 'last' | null>(null);
  const [exitConfirm, setExitConfirm] = useState(false);
  /** Pending destination index when confirming leave of an unanswered question. */
  const [skipConfirmIndex, setSkipConfirmIndex] = useState<number | null>(null);
  const [allowLeave, setAllowLeave] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [savingInFlight, setSavingInFlight] = useState(false);
  const [pendingSave, setPendingSave] = useState(false);
  /** Per-question timer expired with no answer — do not block compulsory submit. */
  const [timedOutUnanswered, setTimedOutUnanswered] = useState<Set<string>>(() => new Set());
  const [closedIds, setClosedIds] = useState<Set<string>>(() => new Set());
  const revisionRef = useRef(0);
  const saveTimer = useRef<number | null>(null);
  const pendingAnswersRef = useRef<AnswerMap | null>(null);
  const persistRef = useRef<(next: AnswerMap) => Promise<void>>(async () => {});
  const saveChainRef = useRef<Promise<void>>(Promise.resolve());
  const autoSubmitted = useRef(false);
  const sessionEndedRef = useRef(false);
  /** Submit, auto-submit, or delete has ended this attempt. Stops the clock and further saves. */
  const attemptClosedRef = useRef(false);
  const stopClockAndLeaveRef = useRef<(resultId?: string) => void>(() => {});
  const answersRef = useRef<AnswerMap>({});
  const attemptIdRef = useRef<string | null>(null);
  const qIndexRef = useRef(0);
  const closedIdsRef = useRef<Set<string>>(new Set());
  const savingInFlightRef = useRef(false);
  const forwardOnlyRef = useRef(false);
  const clockOffsetRef = useRef(0);
  const attemptRef = useRef<AttemptState | null>(null);

  const leaveBlocker = useLeaveGuard(
    !allowLeave && (Boolean(attempt && !busy) || submitting || savingInFlight || pendingSave),
  );

  const syncClock = useCallback((next: AttemptState, receivedAt = Date.now()) => {
    clockOffsetRef.current = clockOffsetMs(next.serverNow, receivedAt);
    attemptRef.current = next;
    setSeconds(remainingSeconds(next, clockOffsetRef.current, receivedAt));
  }, []);

  const applyLoadedAttempt = useCallback(
    (
      data: { attempt: AttemptState; questions: AttemptQuestion[] },
      opts?: { resume?: boolean },
    ) => {
      attemptIdRef.current = data.attempt.id;
      setAttempt(data.attempt);
      setQuestions(data.questions);
      setPresentation(
        data.attempt.presentation === 'all_on_page' ? 'all_on_page' : 'one_at_a_time',
      );
      const fo =
        data.attempt.forwardOnly === true ||
        data.attempt.durationMode === 'per_question' ||
        data.attempt.allowPrevious === false;
      setForwardOnly(fo);
      setShowQuestionPanel(
        data.attempt.durationMode === 'per_question'
          ? false
          : data.attempt.showQuestionPanel !== false,
      );
      revisionRef.current = data.attempt.revision;
      const mapped: AnswerMap = {};
      for (const r of data.attempt.responses) {
        const parsed = answerFromResponse(r.answer);
        if (parsed) mapped[r.questionVersionId] = parsed;
      }
      setAnswers(mapped);
      answersRef.current = mapped;
      const closed = new Set(data.attempt.closedQuestionVersionIds ?? []);
      // Timer-skipped unanswered questions are closed; keep them in timedOut so compulsory submit still works.
      const timedOut = new Set<string>();
      for (const id of closed) {
        if (!isAnswered(mapped[id])) timedOut.add(id);
      }
      setTimedOutUnanswered(timedOut);
      setClosedIds(closed);
      closedIdsRef.current = closed;
      forwardOnlyRef.current = fo;
      let startIndex = 0;
      if (opts?.resume && data.questions.length > 0) {
        const stored = data.attempt.currentQuestionIndex;
        if (typeof stored === 'number' && stored >= 0 && stored < data.questions.length) {
          startIndex = stored;
        } else {
          const firstOpen = data.questions.findIndex((q) => {
            if (closed.has(q.questionVersionId)) return false;
            return !isAnswered(mapped[q.questionVersionId]);
          });
          startIndex = firstOpen >= 0 ? firstOpen : Math.max(0, data.questions.length - 1);
        }
        // Forward-only: never land on a closed question after resume.
        if (fo) {
          while (
            startIndex < data.questions.length &&
            closed.has(data.questions[startIndex]!.questionVersionId)
          ) {
            startIndex += 1;
          }
          if (startIndex >= data.questions.length) {
            startIndex = Math.max(0, data.questions.length - 1);
          }
        }
      }
      setQIndex(startIndex);
      qIndexRef.current = startIndex;
      setMaxVisitedIndex(startIndex);
      autoSubmitted.current = false;
      syncClock(data.attempt);
    },
    [syncClock],
  );

  const load = useCallback(async () => {
    setBusy(true);
    setError('');
    try {
      if (mode === 'start') {
        let data: { attempt: AttemptState; questions: AttemptQuestion[] };
        let resumedOpen = false;
        try {
          data = await startAttempt(id, roundIdParam);
        } catch (err) {
          // A second Start (Strict Mode, or a double click) finds the attempt the first Start created.
          if (
            !(err instanceof ApiError) ||
            err.status !== 409 ||
            !err.message.includes('Resume it instead')
          ) {
            throw err;
          }
          const rows = await listActivities('all');
          const openId = rows.find((row) => row.activityId === id)?.openAttemptId;
          if (!openId) throw err;
          data = await resumeAttempt(openId);
          resumedOpen = true;
        }
        applyLoadedAttempt(data, { resume: resumedOpen });
      } else {
        const data = await resumeAttempt(id);
        if (data.submitted && data.result) {
          clearSubmitIdempotencyKey(data.attempt.id);
          if (data.attempt.roundId) {
            navigate(`/assessments/${data.attempt.activityId}`, { replace: true });
          } else {
            navigate(`/results/${data.result.id}`, { replace: true });
          }
          return;
        }
        applyLoadedAttempt(data, { resume: true });
      }
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Unable to open attempt.');
    } finally {
      setBusy(false);
    }
  }, [applyLoadedAttempt, id, mode, navigate, roundIdParam]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    if (!attempt?.softProctoring) return;

    const block = (e: Event) => {
      e.preventDefault();
    };

    document.addEventListener('copy', block);
    document.addEventListener('cut', block);
    document.addEventListener('paste', block);
    document.addEventListener('contextmenu', block);

    return () => {
      document.removeEventListener('copy', block);
      document.removeEventListener('cut', block);
      document.removeEventListener('paste', block);
      document.removeEventListener('contextmenu', block);
    };
  }, [attempt?.softProctoring]);

  const persist = useCallback(
    async (nextAnswers: AnswerMap) => {
      if (!attempt || sessionEndedRef.current) return;
      const responses = Object.entries(nextAnswers).map(([questionVersionId, answer]) => ({
        questionVersionId,
        answer,
      }));
      const hasProgress = closedIdsRef.current.size > 0 || typeof qIndexRef.current === 'number';
      if (responses.length === 0 && !hasProgress) return;
      setSavingInFlight(true);
      savingInFlightRef.current = true;
      try {
        const saved = await saveAttempt(attempt.id, revisionRef.current, responses, {
          currentQuestionIndex: qIndexRef.current,
          closedQuestionVersionIds: [...closedIdsRef.current],
        });
        revisionRef.current = saved.revision;
        setAttempt(saved.attempt);
      } catch (err) {
        if (err instanceof ApiError && err.status === 404) {
          stopClockAndLeaveRef.current();
          return;
        }
        if (
          err instanceof ApiError &&
          err.status === 409 &&
          /no longer in progress|already submitted/i.test(err.message)
        ) {
          stopClockAndLeaveRef.current();
          return;
        }
        if (err instanceof ApiError && err.status === 409) {
          setError('Your attempt was updated elsewhere. Reloading…');
          await load();
          return;
        }
        if (err instanceof ApiError && err.status === 401) {
          sessionEndedRef.current = true;
          if (saveTimer.current) {
            window.clearTimeout(saveTimer.current);
            saveTimer.current = null;
          }
          pendingAnswersRef.current = null;
          void participantSignOut();
          setError('Your session ended. Sign in again to continue.');
          navigate('/login', { replace: true });
          return;
        }
        setError(
          err instanceof ApiError
            ? err.message
            : 'Could not save your answers. Check your connection and try again.',
        );
      } finally {
        setSavingInFlight(false);
        savingInFlightRef.current = false;
      }
    },
    [attempt, load, navigate],
  );

  const stopClockAndLeave = useCallback(
    (resultId?: string) => {
      attemptClosedRef.current = true;
      if (saveTimer.current) {
        window.clearTimeout(saveTimer.current);
        saveTimer.current = null;
      }
      pendingAnswersRef.current = null;
      const activityId = attempt?.activityId;
      const roundId = attempt?.roundId;
      flushSync(() => {
        setAllowLeave(true);
        setSeconds(0);
        setAttempt(null);
        setSubmitting(false);
      });
      if (resultId && !roundId) {
        navigate(`/results/${resultId}`, { replace: true });
        return;
      }
      if (activityId) {
        navigate(roundId ? `/assessments/${activityId}` : `/quizzes/${activityId}`, {
          replace: true,
        });
        return;
      }
      navigate(roundId ? '/assessments' : '/quizzes', { replace: true });
    },
    [attempt?.activityId, attempt?.roundId, navigate],
  );
  stopClockAndLeaveRef.current = stopClockAndLeave;

  persistRef.current = persist;

  function enqueueSave(next: AnswerMap) {
    saveChainRef.current = saveChainRef.current
      .catch(() => undefined)
      .then(() => persistRef.current(next));
    return saveChainRef.current;
  }

  function queueSave(next: AnswerMap) {
    if (sessionEndedRef.current || attemptClosedRef.current) return;
    if (saveTimer.current) window.clearTimeout(saveTimer.current);
    pendingAnswersRef.current = next;
    setPendingSave(true);
    saveTimer.current = window.setTimeout(() => {
      const latest = pendingAnswersRef.current ?? next;
      pendingAnswersRef.current = null;
      setPendingSave(false);
      void enqueueSave(latest);
    }, 400);
  }

  useEffect(() => {
    answersRef.current = answers;
  }, [answers]);

  useEffect(() => {
    qIndexRef.current = qIndex;
  }, [qIndex]);

  useEffect(() => {
    closedIdsRef.current = closedIds;
  }, [closedIds]);

  useEffect(() => {
    forwardOnlyRef.current = forwardOnly;
  }, [forwardOnly]);

  useEffect(() => {
    return () => {
      if (saveTimer.current) {
        window.clearTimeout(saveTimer.current);
        saveTimer.current = null;
      }
      const pending = pendingAnswersRef.current;
      pendingAnswersRef.current = null;
      if (pending && !attemptClosedRef.current) void enqueueSave(pending);
    };
  }, []);

  useEffect(() => {
    // Tab/minimize must not save or reset. Only flush on a real page close/hide of the document.
    const flushKeepalive = () => {
      if (sessionEndedRef.current || attemptClosedRef.current) return;
      const attemptId = attemptIdRef.current;
      if (!attemptId) return;
      // Avoid a second save with the same revision while a normal save is in flight.
      if (savingInFlightRef.current) return;
      if (saveTimer.current) {
        window.clearTimeout(saveTimer.current);
        saveTimer.current = null;
      }
      const latest = pendingAnswersRef.current ?? answersRef.current;
      pendingAnswersRef.current = null;
      const responses = Object.entries(latest).map(([questionVersionId, answer]) => ({
        questionVersionId,
        answer,
      }));
      if (responses.length === 0) return;
      saveAttemptKeepalive(attemptId, revisionRef.current, responses, {
        currentQuestionIndex: qIndexRef.current,
        closedQuestionVersionIds: [...closedIdsRef.current],
      });
    };
    window.addEventListener('pagehide', flushKeepalive);
    return () => {
      window.removeEventListener('pagehide', flushKeepalive);
    };
  }, []);

  useEffect(() => {
    if (!attempt || busy || submitting || attemptClosedRef.current) return;
    const attemptId = attempt.id;
    let ticks = 0;
    const t = window.setInterval(() => {
      if (attemptClosedRef.current) return;
      const current = attemptRef.current;
      if (current) setSeconds(remainingSeconds(current, clockOffsetRef.current));
      ticks += 1;
      // Another tab may have submitted, or an admin may have deleted this attempt.
      if (ticks % 8 !== 0 || savingInFlightRef.current) return;
      void resumeAttempt(attemptId)
        .then((data) => {
          if (attemptClosedRef.current) return;
          if (data.submitted) {
            if (data.attempt.id) clearSubmitIdempotencyKey(data.attempt.id);
            stopClockAndLeaveRef.current(data.attempt.roundId ? undefined : data.result?.id);
            return;
          }
          syncClock(data.attempt);
        })
        .catch((err: unknown) => {
          if (attemptClosedRef.current) return;
          if (err instanceof ApiError && (err.status === 404 || err.status === 409)) {
            stopClockAndLeaveRef.current();
          }
        });
    }, 1000);
    return () => window.clearInterval(t);
  }, [attempt, busy, submitting, syncClock]);

  useEffect(() => {
    const onVisible = () => {
      if (document.visibilityState !== 'visible') return;
      const current = attemptRef.current;
      if (!current || attemptClosedRef.current) return;
      setSeconds(remainingSeconds(current, clockOffsetRef.current));
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => document.removeEventListener('visibilitychange', onVisible);
  }, []);

  useEffect(() => {
    if (leaveBlocker.state === 'blocked') setExitConfirm(true);
  }, [leaveBlocker.state]);

  const allOnPage = presentation === 'all_on_page';

  useEffect(() => {
    setMaxVisitedIndex((prev) => Math.max(prev, qIndex));
  }, [qIndex]);

  function closeQuestion(questionVersionId: string) {
    if (!forwardOnlyRef.current) return;
    setClosedIds((prev) => {
      if (prev.has(questionVersionId)) return prev;
      const next = new Set(prev);
      next.add(questionVersionId);
      closedIdsRef.current = next;
      return next;
    });
  }

  const doSubmit = useCallback(
    async (force = false) => {
      if (!attempt || submitting) return;
      if (!force) {
        setConfirm(true);
        return;
      }
      if (saveTimer.current) {
        window.clearTimeout(saveTimer.current);
        saveTimer.current = null;
      }
      const latest = pendingAnswersRef.current ?? answers;
      pendingAnswersRef.current = null;
      setSubmitting(true);
      setConfirm(false);
      const key = submitIdempotencyKeyFor(attempt.id);
      // The guard must be off before navigate() runs, so commit the state synchronously.
      const leaveSubmitted = (resultId: string) => {
        stopClockAndLeaveRef.current(attempt.roundId ? undefined : resultId);
      };
      try {
        if (Object.keys(latest).length) await enqueueSave(latest);
        await saveChainRef.current.catch(() => undefined);
        const data = await submitAttempt(attempt.id, key);
        clearSubmitIdempotencyKey(attempt.id);
        leaveSubmitted(data.result.id);
      } catch (err) {
        // Response may have committed on the server — align UI.
        let stillOpen = false;
        try {
          const resumed = await resumeAttempt(attempt.id);
          if (resumed.submitted && resumed.result) {
            clearSubmitIdempotencyKey(attempt.id);
            setError('');
            leaveSubmitted(resumed.result.id);
            return;
          }
          stillOpen = true;
        } catch {
          /* fall through to error */
        }
        if (!stillOpen && err instanceof ApiError && (err.status === 404 || err.status === 409)) {
          stopClockAndLeaveRef.current();
          return;
        }
        setError(
          err instanceof ApiError
            ? err.message
            : 'Submit failed. If you already submitted, reload to see your result.',
        );
        setSubmitting(false);
      }
    },
    [answers, attempt, submitting],
  );

  const goToNextQuestionWithRenewedDeadline = useCallback(async () => {
    if (!attempt || submitting) return;
    if (saveTimer.current) {
      window.clearTimeout(saveTimer.current);
      saveTimer.current = null;
    }
    const leaving = questions[qIndexRef.current];
    if (leaving) {
      setClosedIds((prev) => {
        if (prev.has(leaving.questionVersionId)) return prev;
        const next = new Set(prev);
        next.add(leaving.questionVersionId);
        closedIdsRef.current = next;
        return next;
      });
    }
    const latest = pendingAnswersRef.current ?? answersRef.current;
    pendingAnswersRef.current = null;
    setPendingSave(false);
    try {
      // Always flush progress (closed questions + index) before renewing the deadline.
      await enqueueSave(latest);
      await saveChainRef.current.catch(() => undefined);
      const data = await advanceAttempt(attempt.id);
      if (data.submitted && data.result) {
        clearSubmitIdempotencyKey(attempt.id);
        stopClockAndLeaveRef.current(attempt.roundId ? undefined : data.result.id);
        return;
      }
      setAttempt(data.attempt);
      syncClock(data.attempt);
      autoSubmitted.current = false;
      setQIndex((i) => {
        let next = Math.min(i + 1, Math.max(0, questions.length - 1));
        while (
          next < questions.length &&
          closedIdsRef.current.has(questions[next]!.questionVersionId)
        ) {
          next += 1;
        }
        if (next >= questions.length) next = Math.max(0, questions.length - 1);
        qIndexRef.current = next;
        return next;
      });
    } catch (err) {
      autoSubmitted.current = false;
      if (err instanceof ApiError && (err.status === 404 || err.status === 409)) {
        stopClockAndLeaveRef.current();
        return;
      }
      setError(err instanceof ApiError ? err.message : 'Could not move to the next question.');
    }
  }, [attempt, questions, submitting, syncClock]);

  useEffect(() => {
    if (!attempt || busy || seconds > 0 || autoSubmitted.current || submitting) return;
    autoSubmitted.current = true;
    if (attempt.durationMode === 'per_question') {
      const current = questions[qIndex];
      if (current) {
        closeQuestion(current.questionVersionId);
        if (!isAnswered(answersRef.current[current.questionVersionId])) {
          setTimedOutUnanswered((prev) => {
            if (prev.has(current.questionVersionId)) return prev;
            const next = new Set(prev);
            next.add(current.questionVersionId);
            return next;
          });
        }
      }
      const isLast = qIndex >= questions.length - 1;
      if (isLast) {
        void doSubmit(true);
      } else {
        void goToNextQuestionWithRenewedDeadline();
      }
      return;
    }
    void doSubmit(true);
  }, [
    attempt,
    busy,
    doSubmit,
    goToNextQuestionWithRenewedDeadline,
    qIndex,
    questions,
    seconds,
    submitting,
  ]);

  function setAnswer(questionVersionId: string, answer: AttemptAnswerValue) {
    setTimedOutUnanswered((prev) => {
      if (!prev.has(questionVersionId)) return prev;
      const next = new Set(prev);
      next.delete(questionVersionId);
      return next;
    });
    const next = { ...answers, [questionVersionId]: answer };
    setAnswers(next);
    queueSave(next);
  }

  function clearAnswer(questionVersionId: string) {
    const next = { ...answers };
    delete next[questionVersionId];
    setAnswers(next);
    queueSave(next);
  }

  function advanceToQuestion(index: number) {
    const leaving = questions[qIndex];
    if (leaving && index !== qIndex && forwardOnly) {
      closeQuestion(leaving.questionVersionId);
    }
    if (allOnPage) {
      document.getElementById(`attempt-q-${index}`)?.scrollIntoView({
        behavior: 'smooth',
        block: 'start',
      });
    }
    setQIndex(index);
    qIndexRef.current = index;
  }

  const questionsCompulsory = attempt?.questionsCompulsory !== false;

  function currentQuestionAnswered() {
    const current = questions[qIndex];
    if (!current) return true;
    return isAnswered(answers[current.questionVersionId]);
  }

  function shouldWarnBeforeLeavingUnanswered() {
    if (questionsCompulsory) return false;
    const current = questions[qIndex];
    if (!current) return false;
    if (isAnswered(answers[current.questionVersionId])) return false;
    // Warn only when they cannot return (per-question or Allow Previous off).
    return forwardOnly;
  }

  function goToQuestion(index: number) {
    if (forwardOnly) {
      // Closed questions stay closed — never navigate back to them.
      const target = questions[index];
      if (target && closedIds.has(target.questionVersionId) && index < qIndex) return;
      // One-at-a-time: no sidebar jumps — only Next / Previous chrome advances.
      if (!allOnPage && index !== qIndex) return;
      // All-on-page: may jump forward, never back past farthest visited.
      if (allOnPage && index < maxVisitedIndex) return;
    }
    if (index === qIndex) {
      advanceToQuestion(index);
      return;
    }
    // Warn when moving ahead past an unanswered question they may not return to.
    if (index > qIndex && shouldWarnBeforeLeavingUnanswered()) {
      setSkipConfirmIndex(index);
      return;
    }
    advanceToQuestion(index);
  }

  function confirmSkipUnanswered() {
    if (skipConfirmIndex == null) return;
    const next = skipConfirmIndex;
    setSkipConfirmIndex(null);
    if (attempt?.durationMode === 'per_question') {
      void goToNextQuestionWithRenewedDeadline();
      return;
    }
    advanceToQuestion(next);
  }

  function requestNext() {
    const next = qIndex + 1;
    if (next >= questions.length) return;
    if (questionsCompulsory && !currentQuestionAnswered()) return;
    if (attempt?.durationMode === 'per_question') {
      if (shouldWarnBeforeLeavingUnanswered()) {
        setSkipConfirmIndex(next);
        return;
      }
      void goToNextQuestionWithRenewedDeadline();
      return;
    }
    if (shouldWarnBeforeLeavingUnanswered()) {
      setSkipConfirmIndex(next);
      return;
    }
    advanceToQuestion(next);
  }

  function exitDestination() {
    if (!attempt) return '/dashboard';
    if (attempt.roundId || attempt.activityKind === 'assessment') {
      return `/assessments/${attempt.activityId}`;
    }
    return `/quizzes/${attempt.activityId}`;
  }

  async function confirmExit() {
    if (saveTimer.current) {
      window.clearTimeout(saveTimer.current);
      saveTimer.current = null;
    }
    const latest = pendingAnswersRef.current ?? answers;
    pendingAnswersRef.current = null;
    try {
      if (Object.keys(latest).length) await enqueueSave(latest);
      await saveChainRef.current.catch(() => undefined);
    } catch {
      /* still allow leave — keepalive flush may have covered it */
    }
    if (attempt?.onExit === 'discard_attempt') {
      try {
        await abandonAttempt(attempt.id);
      } catch (err) {
        setError(err instanceof ApiError ? err.message : 'Could not leave this attempt.');
        setExitConfirm(false);
        if (leaveBlocker.state === 'blocked') leaveBlocker.reset();
        return;
      }
    }
    setExitConfirm(false);
    if (leaveBlocker.state === 'blocked') {
      leaveBlocker.proceed();
      return;
    }
    flushSync(() => setAllowLeave(true));
    navigate(exitDestination());
  }

  const answeredCount = useMemo(
    () => Object.values(answers).filter((a) => isAnswered(a)).length,
    [answers],
  );
  const allAnswered = questions.length > 0 && answeredCount === questions.length;
  /**
   * Compulsory submit gate. Unanswered does not block when:
   * - the per-question timer expired on that item, or
   * - forward-only / per-question left it behind (cannot go back).
   */
  const allRequiredAnswered = useMemo(() => {
    if (questions.length === 0) return false;
    return questions.every((question, index) => {
      if (isAnswered(answers[question.questionVersionId])) return true;
      if (timedOutUnanswered.has(question.questionVersionId)) return true;
      if (!allOnPage && forwardOnly && index < qIndex) return true;
      return false;
    });
  }, [allOnPage, answers, forwardOnly, qIndex, questions, timedOutUnanswered]);
  const unansweredCount = Math.max(0, questions.length - answeredCount);
  const markedSorted = useMemo(() => [...marked].sort((a, b) => a - b), [marked]);
  const showOverview = showQuestionPanel && !forwardOnly;
  const overviewStatuses = useMemo(
    () =>
      questions.map((question, index) => {
        if (marked.includes(index)) return 'review' as const;
        if (isAnswered(answers[question.questionVersionId])) return 'answered' as const;
        return 'unanswered' as const;
      }),
    [answers, marked, questions],
  );
  const q = questions[qIndex];
  const currentAnswered = q ? isAnswered(answers[q.questionVersionId]) : true;
  const onSubmitSurface = allOnPage || qIndex >= questions.length - 1;
  const nextDisabled = questionsCompulsory && !allOnPage && !currentAnswered;
  const submitDisabled =
    submitting || (questionsCompulsory && onSubmitSurface && !allRequiredAnswered);

  function requestSubmit() {
    if (submitting) return;
    if (questionsCompulsory) {
      if (!allRequiredAnswered) return;
      void doSubmit(false);
      return;
    }
    if (!allAnswered) {
      const onLastOneAtATime = !allOnPage && qIndex >= questions.length - 1;
      setSubmitUnansweredKind(onLastOneAtATime && !currentAnswered ? 'last' : 'overall');
      return;
    }
    void doSubmit(false);
  }

  function reviewMarked() {
    setConfirm(false);
    const first = markedSorted[0];
    if (first !== undefined) setQIndex(first);
  }

  if (busy && !attempt) {
    return <PageLoader />;
  }

  if (error && !attempt) {
    return (
      <div className="pg">
        <p className="portal-note">{error}</p>
        <button className="begin" type="button" onClick={() => navigate('/dashboard')}>
          Back to home
        </button>
      </div>
    );
  }

  if (!attempt || questions.length === 0 || (!allOnPage && !q)) return null;

  const saving = savingInFlight || pendingSave;
  const perq = attempt.durationMode === 'per_question';
  const low = perq ? seconds <= 3 : seconds <= 60;
  const reviewCount = marked.length;
  const dialog = confirm
    ? {
        title: `Submit your ${attempt.activityKind === 'assessment' ? 'assessment' : 'quiz'}?`,
        body: `You answered ${answeredCount} of ${questions.length} questions.${reviewCount ? ` ${reviewCount} ${reviewCount > 1 ? 'are' : 'is'} marked for review.` : ''} Once you submit, your answers cannot be changed.`,
        stay: 'Keep reviewing',
        go: 'Submit',
        onStay: () => (markedSorted.length ? reviewMarked() : setConfirm(false)),
        onGo: () => void doSubmit(true),
      }
    : exitConfirm
      ? {
          title: 'Leave this attempt?',
          body:
            attempt.onExit === 'discard_attempt'
              ? attempt.discardUsesAttempt === false
                ? 'Leaving now discards your answers. This attempt is not used, so you can start again. Refreshing or closing the tab keeps the timer running.'
                : 'Leaving now discards this attempt and uses one attempt. If none are left, you cannot start again. Refreshing or closing the tab keeps the timer running.'
              : 'Your answers are saved and the timer keeps running. You can continue from the activity page.',
          stay: 'Stay',
          go: attempt.onExit === 'discard_attempt' ? 'Discard and leave' : 'Leave',
          onStay: () => {
            setExitConfirm(false);
            if (leaveBlocker.state === 'blocked') leaveBlocker.reset();
          },
          onGo: () => void confirmExit(),
        }
      : submitUnansweredKind != null
        ? {
            title: 'Submit with unanswered questions?',
            body:
              submitUnansweredKind === 'last'
                ? 'You have not answered this question. Once submitted, you cannot change your answers.'
                : `You have ${unansweredCount} unanswered ${unansweredCount === 1 ? 'question' : 'questions'}. Once submitted, you cannot change your answers.`,
            stay: 'Go back',
            go: 'Submit anyway',
            onStay: () => setSubmitUnansweredKind(null),
            onGo: () => {
              setSubmitUnansweredKind(null);
              void doSubmit(true);
            },
          }
        : skipConfirmIndex != null
          ? {
              title: 'Continue without answering?',
              body: 'You have not answered this question. You cannot return to it after moving on.',
              stay: 'Stay here',
              go: 'Continue',
              onStay: () => setSkipConfirmIndex(null),
              onGo: confirmSkipUnanswered,
            }
          : null;

  return (
    <>
      <div className="qbar">
        <div className="brand">
          <img src="/brand.svg" alt="" />
          <span>BrainPulses</span>
        </div>
        <div className={`tmr ${low ? 'low' : ''} tmr-end`}>
          <i>
            <svg
              width="16"
              height="16"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              aria-hidden
            >
              <circle cx="12" cy="13" r="8" />
              <path d="M12 9v4l2.5 2M9 2h6" />
            </svg>
          </i>
          <span className="tl">
            <small>Time left</small>
            <b>{timeRemaining(Math.max(seconds, 0))}</b>
          </span>
        </div>
        <ThemeButton />
        <button
          className="xb"
          type="button"
          title="Exit"
          aria-label="Exit quiz"
          onClick={() => setExitConfirm(true)}
        >
          ×
        </button>
      </div>
      {error ? <p className="portal-note">{error}</p> : null}
      <div className={`exam-layout${showOverview ? ' has-overview' : ''}`}>
        <div className="exam-main">
          {!allOnPage && q?.passageText ? (
            <div className="qrow">
              <PassagePanel text={q.passageText} range={passageQuestionRange(questions, qIndex)} />
              <section className="qcard">
                <AttemptQuestionBlock
                  question={q}
                  index={qIndex}
                  total={questions.length}
                  answer={answers[q.questionVersionId]}
                  marked={marked.includes(qIndex)}
                  showMarkForReview={!perq && !forwardOnly}
                  showPassageInline={false}
                  perQuestionSeconds={perq ? attempt.perQuestionSeconds : null}
                  onAnswer={(value) => setAnswer(q.questionVersionId, value)}
                  onClear={() => clearAnswer(q.questionVersionId)}
                  onToggleMarked={() =>
                    setMarked((prev) =>
                      prev.includes(qIndex)
                        ? prev.filter((idx) => idx !== qIndex)
                        : [...prev, qIndex],
                    )
                  }
                />
                <div className="qf">
                  <button
                    type="button"
                    className="p"
                    id="prev"
                    disabled={qIndex === 0 || perq || forwardOnly}
                    onClick={() => {
                      if (qIndex > 0 && !perq && !forwardOnly) setQIndex(qIndex - 1);
                    }}
                  >
                    Previous
                  </button>
                  <span className="c" id="attempt-submit-status">
                    {answeredCount} of {questions.length} answered
                    {reviewCount ? ` · ${reviewCount} marked for review` : ''}
                    {questionsCompulsory && onSubmitSurface && !allRequiredAnswered
                      ? ' · Answer every remaining question to submit'
                      : ''}
                    {questionsCompulsory && !onSubmitSurface && !currentAnswered
                      ? ' · Answer to continue'
                      : ''}
                    {saving ? ' · Saving…' : ''}
                  </span>
                  {qIndex >= questions.length - 1 ? (
                    showOverview ? null : (
                      <button
                        type="button"
                        className="nx sub"
                        id="next"
                        disabled={submitDisabled}
                        aria-describedby="attempt-submit-status"
                        onClick={requestSubmit}
                      >
                        Submit
                      </button>
                    )
                  ) : (
                    <button
                      type="button"
                      className="nx"
                      id="next"
                      disabled={nextDisabled}
                      onClick={requestNext}
                    >
                      Next question
                      <span aria-hidden="true">→</span>
                    </button>
                  )}
                </div>
              </section>
            </div>
          ) : (
            <div className="qwrap">
              <section className="qcard">
                {allOnPage ? (
                  questions.map((question, i) => {
                    const passageText = question.passageText?.trim() ?? '';
                    const showPassage =
                      Boolean(passageText) &&
                      (i === 0 || questions[i - 1]?.passageText?.trim() !== passageText);
                    return (
                      <AttemptQuestionBlock
                        key={question.questionVersionId}
                        id={`attempt-q-${i}`}
                        question={question}
                        index={i}
                        total={questions.length}
                        answer={answers[question.questionVersionId]}
                        marked={marked.includes(i)}
                        showMarkForReview={!perq && !forwardOnly}
                        showPassageInline={showPassage}
                        passageRange={showPassage ? passageQuestionRange(questions, i) : null}
                        perQuestionSeconds={perq ? attempt.perQuestionSeconds : null}
                        onAnswer={(value) => setAnswer(question.questionVersionId, value)}
                        onClear={() => clearAnswer(question.questionVersionId)}
                        onToggleMarked={() =>
                          setMarked((prev) =>
                            prev.includes(i) ? prev.filter((idx) => idx !== i) : [...prev, i],
                          )
                        }
                      />
                    );
                  })
                ) : q ? (
                  <AttemptQuestionBlock
                    question={q}
                    index={qIndex}
                    total={questions.length}
                    answer={answers[q.questionVersionId]}
                    marked={marked.includes(qIndex)}
                    showMarkForReview={!perq && !forwardOnly}
                    perQuestionSeconds={perq ? attempt.perQuestionSeconds : null}
                    onAnswer={(value) => setAnswer(q.questionVersionId, value)}
                    onClear={() => clearAnswer(q.questionVersionId)}
                    onToggleMarked={() =>
                      setMarked((prev) =>
                        prev.includes(qIndex)
                          ? prev.filter((idx) => idx !== qIndex)
                          : [...prev, qIndex],
                      )
                    }
                  />
                ) : null}
                <div className="qf">
                  <button
                    type="button"
                    className="p"
                    id="prev"
                    disabled={qIndex === 0 || perq || forwardOnly || allOnPage}
                    onClick={() => {
                      if (qIndex > 0 && !perq && !forwardOnly) setQIndex(qIndex - 1);
                    }}
                  >
                    Previous
                  </button>
                  <span className="c" id="attempt-submit-status">
                    {answeredCount} of {questions.length} answered
                    {reviewCount ? ` · ${reviewCount} marked for review` : ''}
                    {questionsCompulsory && onSubmitSurface && !allRequiredAnswered
                      ? ' · Answer every remaining question to submit'
                      : ''}
                    {questionsCompulsory && !onSubmitSurface && !currentAnswered
                      ? ' · Answer to continue'
                      : ''}
                    {saving ? ' · Saving…' : ''}
                  </span>
                  {allOnPage || qIndex >= questions.length - 1 ? (
                    showOverview ? null : (
                      <button
                        type="button"
                        className="nx sub"
                        id="next"
                        disabled={submitDisabled}
                        aria-describedby="attempt-submit-status"
                        onClick={requestSubmit}
                      >
                        Submit
                      </button>
                    )
                  ) : (
                    <button
                      type="button"
                      className="nx"
                      id="next"
                      disabled={nextDisabled}
                      onClick={requestNext}
                    >
                      Next question
                      <span aria-hidden="true">→</span>
                    </button>
                  )}
                </div>
              </section>
            </div>
          )}
        </div>
        {showOverview ? (
          <QuestionOverviewPanel
            total={questions.length}
            answeredCount={answeredCount}
            unansweredCount={unansweredCount}
            reviewCount={reviewCount}
            currentIndex={qIndex}
            allOnPage={allOnPage}
            statuses={overviewStatuses}
            submitDisabled={submitDisabled}
            onSelect={goToQuestion}
            onSubmit={requestSubmit}
          />
        ) : null}
      </div>
      <div className={`dlg ${dialog ? 'open' : ''}`}>
        {dialog ? (
          <div className="dc" role="dialog" aria-modal="true">
            <h3>{dialog.title}</h3>
            <p>{dialog.body}</p>
            <div className="da">
              <button className="s" type="button" onClick={dialog.onStay}>
                {dialog.stay}
              </button>
              <button className="p" type="button" disabled={submitting} onClick={dialog.onGo}>
                {dialog.go}
              </button>
            </div>
          </div>
        ) : null}
      </div>
    </>
  );
}
