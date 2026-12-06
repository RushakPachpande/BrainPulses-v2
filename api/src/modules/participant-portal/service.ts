import { Prisma } from '#prisma';
import { notFound } from '../../lib/errors.js';
import { assertParticipantPageEnabled } from '../../lib/participant-pages.js';
import { buildPage, listEnvelope, prismaCursorArgs } from '../../lib/pagination.js';
import { prisma } from '../../lib/prisma.js';
import { servedQuestionCount } from '../../lib/question-order.js';
import { isQuizScoreVisible, parseQuizSettings } from '../../lib/quiz-settings.js';
import {
  assessmentAttemptState,
  canRetryRound,
  parseRoundRow,
  resolveParticipantRoundState,
  resultClearsRound,
  roundGateSatisfied,
  roundIsCleared,
  roundNeedsPublish,
} from '../../lib/round-unlock.js';
import { closeSupersededOpenAttempts } from '../attempts/service.js';
import { correctAnswerLabels, scoreObjective, toNumber } from '../attempts/scoring.js';
import type { z } from 'zod';
import type {
  patchProfileSchema,
  participantActivitiesQuerySchema,
  participantResultsQuerySchema,
} from './schema.js';

function explanationFromAnswerKey(answerKey: Prisma.JsonValue): string | null {
  if (!answerKey || typeof answerKey !== 'object' || Array.isArray(answerKey)) return null;
  const value = (answerKey as Record<string, unknown>).explanation;
  return typeof value === 'string' && value.trim() ? value.trim() : null;
}

export async function getMe(organizationId: string, participantId: string) {
  const participant = await prisma.participant.findFirst({
    where: { organizationId, id: participantId, isActive: true },
    include: { organization: { select: { id: true, name: true, slug: true } } },
  });
  if (!participant) throw notFound('Participant not found.');
  return {
    id: participant.id,
    code: participant.code,
    name: participant.name,
    email: participant.email,
    phone: participant.phone,
    course: participant.course,
    city: participant.city,
    organization: participant.organization,
  };
}

export async function patchMe(
  organizationId: string,
  participantId: string,
  input: z.infer<typeof patchProfileSchema>,
) {
  const existing = await prisma.participant.findFirst({
    where: { organizationId, id: participantId, isActive: true },
  });
  if (!existing) throw notFound('Participant not found.');
  await assertParticipantPageEnabled(organizationId, 'profile');

  await prisma.participant.updateMany({
    where: { organizationId, id: participantId },
    data: {
      ...(input.name !== undefined ? { name: input.name } : {}),
    },
  });

  return getMe(organizationId, participantId);
}

export async function listMyActivities(
  organizationId: string,
  participantId: string,
  query: z.infer<typeof participantActivitiesQuerySchema>,
) {
  await closeSupersededOpenAttempts(organizationId, participantId);
  const where: Prisma.RegistrationWhereInput = {
    organizationId,
    participantId,
    status: 'assigned',
    activity: {
      status: { in: ['active', 'completed'] },
      ...(query.kind === 'all' ? {} : { kind: query.kind }),
      ...(query.q
        ? {
            OR: [
              { name: { contains: query.q, mode: 'insensitive' } },
              { subtitle: { contains: query.q, mode: 'insensitive' } },
              { code: { contains: query.q, mode: 'insensitive' } },
            ],
          }
        : {}),
    },
  };

  const [total, rows] = await Promise.all([
    prisma.registration.count({ where }),
    prisma.registration.findMany({
      where,
      include: {
        activity: {
          include: {
            activityBanks: {
              include: {
                bank: {
                  include: {
                    questions: {
                      where: { isActive: true },
                      select: { id: true, passageId: true, sortOrder: true },
                    },
                  },
                },
              },
            },
            rounds: {
              orderBy: { sortOrder: 'asc' },
              include: {
                localBank: {
                  include: {
                    questions: {
                      where: { isActive: true },
                      select: { id: true, passageId: true, sortOrder: true },
                    },
                  },
                },
              },
            },
            sponsor: { select: { name: true, imageFileId: true } },
            contest: { select: { name: true, imageFileId: true } },
            reattemptGrants: {
              where: { participantId, consumedAt: null },
              select: { id: true },
            },
            attempts: {
              where: { participantId },
              orderBy: { startedAt: 'desc' },
              include: { result: true },
            },
          },
        },
      },
      ...prismaCursorArgs(query),
    }),
  ]);

  const { items, page } = buildPage(rows, query.limit, total);
  const now = new Date();
  return listEnvelope(
    items.map((row) => {
      const activity = row.activity;
      const isAssessment = activity.kind === 'assessment';

      const quizSettings = isAssessment ? null : parseQuizSettings(activity.settings);
      const questionCount = isAssessment
        ? activity.rounds.reduce((n, round) => {
            const settings = parseRoundRow(round);
            return (
              n + servedQuestionCount(round.localBank?.questions ?? [], settings.questionLimit)
            );
          }, 0)
        : servedQuestionCount(
            activity.activityBanks.flatMap((ab) => ab.bank.questions),
            quizSettings?.questionLimit ?? null,
          );

      const attempts = activity.attempts;
      const openAttempt = attempts.find((a) => a.status === 'in_progress');
      const latest = attempts[0];

      // Mirrors startAttempt guards so the client does not offer Start → 403.
      let canAttempt = activity.status === 'active';
      let attemptBlockedReason: string | null = null;
      if (activity.status !== 'active') {
        attemptBlockedReason =
          activity.status === 'completed'
            ? 'This activity is closed.'
            : 'Activity is not open for attempts.';
      } else if (activity.startsAt && activity.startsAt > now) {
        canAttempt = false;
        attemptBlockedReason = 'Activity has not started yet.';
      } else if (activity.endsAt && activity.endsAt < now) {
        canAttempt = false;
        attemptBlockedReason = 'Activity window has ended.';
      }

      const rounds = isAssessment
        ? activity.rounds.map((round, index) => {
            const roundAttempts = attempts.filter((a) => a.roundId === round.id);
            const open = roundAttempts.find((a) => a.status === 'in_progress');
            const submitted = roundAttempts.filter(
              (a) => a.status === 'submitted' || a.status === 'auto_submitted' || Boolean(a.result),
            );
            const latestDone = submitted[0] ?? null;
            const latestResult = latestDone?.result ?? null;
            const roundSettings = parseRoundRow(round);
            const needsPublish = roundNeedsPublish(roundSettings);
            const cleared = roundIsCleared(attempts, round.id, roundSettings, needsPublish);

            let previousCleared = true;
            if (index > 0) {
              const prev = activity.rounds[index - 1]!;
              const prevSettings = parseRoundRow(prev);
              previousCleared = roundGateSatisfied(
                attempts,
                prev.id,
                prevSettings,
                roundNeedsPublish(prevSettings),
              );
            }

            const state = resolveParticipantRoundState({
              hasOpenAttempt: Boolean(open),
              activityOpen: canAttempt,
              previousGateSatisfied: previousCleared,
              canRetry: canRetryRound(attempts, round.id, roundSettings, needsPublish),
              cleared,
            });

            const qCount = servedQuestionCount(
              round.localBank?.questions ?? [],
              roundSettings.questionLimit,
            );
            const published = latestResult?.releaseStatus === 'published';
            return {
              id: round.id,
              name: round.name,
              sortOrder: round.sortOrder,
              instructions: round.instructions ?? null,
              imageFileId: round.imageFileId,
              durationMinutes: roundSettings.durationMinutes ?? activity.durationMinutes,
              questionCount: qCount,
              state,
              openAttemptId: open?.id ?? null,
              latestResultId: latestDone?.result?.id ?? null,
              attemptsUsed: roundAttempts.filter(
                (attempt) =>
                  attempt.status === 'submitted' ||
                  attempt.status === 'auto_submitted' ||
                  attempt.status === 'abandoned',
              ).length,
              onExit: roundSettings.onExit,
              discardUsesAttempt: roundSettings.discardUsesAttempt,
              maxAttempts: roundSettings.maxAttempts,
              passRequired: roundSettings.passRequired,
              passed: latestResult ? resultClearsRound(latestResult, roundSettings, false) : null,
              resultPendingPublish: Boolean(
                latestResult && !isQuizScoreVisible(roundSettings, Boolean(published)),
              ),
            };
          })
        : undefined;

      let attemptState: 'not_started' | 'in_progress' | 'submitted' = 'not_started';
      if (isAssessment && rounds && rounds.length > 0) {
        attemptState = assessmentAttemptState({
          hasOpenAttempt: Boolean(openAttempt),
          hasAnyAttempt: attempts.length > 0,
          roundStates: rounds.map((round) => round.state),
        });
      } else if (latest) {
        if (latest.status === 'in_progress') attemptState = 'in_progress';
        else if (
          latest.status === 'submitted' ||
          latest.status === 'auto_submitted' ||
          latest.result
        ) {
          attemptState = 'submitted';
        }
      }

      const latestCompleted = attempts.find(
        (a) => a.status === 'submitted' || a.status === 'auto_submitted' || Boolean(a.result),
      );

      const attemptsUsed = attempts.filter(
        (a) =>
          a.status === 'submitted' || a.status === 'auto_submitted' || a.status === 'abandoned',
      ).length;
      const extraAttempts = activity.reattemptGrants.length;
      const maxAttempts = quizSettings ? quizSettings.maxAttempts : null;
      const underCap = !quizSettings || maxAttempts == null || attemptsUsed < maxAttempts;
      const canStartAnother =
        activity.kind === 'quiz' && canAttempt && !openAttempt && (underCap || extraAttempts > 0);

      return {
        registrationId: row.id,
        activityId: activity.id,
        code: activity.code,
        name: activity.name,
        subtitle: activity.subtitle,
        kind: activity.kind,
        status: activity.status,
        durationMinutes: activity.durationMinutes,
        startsAt: activity.startsAt,
        endsAt: activity.endsAt,
        questionCount,
        attemptState,
        canAttempt,
        attemptBlockedReason,
        openAttemptId: openAttempt?.id ?? null,
        latestResultId: latestCompleted?.result?.id ?? null,
        latestPercent: latestCompleted?.result ? toNumber(latestCompleted.result.percent) : null,
        attemptsUsed,
        ...(activity.kind === 'quiz'
          ? {
              maxAttempts,
              extraAttempts,
              canStartAnother,
              onExit: quizSettings?.onExit ?? 'keep_timer',
              discardUsesAttempt: quizSettings?.discardUsesAttempt ?? true,
            }
          : {}),
        instructions: activity.instructions ?? null,
        imageFileId: activity.imageFileId ?? null,
        sponsorName: activity.sponsor?.name ?? null,
        sponsorImageFileId: activity.sponsor?.imageFileId ?? null,
        contestName: activity.contest?.name ?? null,
        contestImageFileId: activity.contest?.imageFileId ?? null,
        ...(rounds ? { rounds } : {}),
      };
    }),
    page,
  );
}

export async function listMyResults(
  organizationId: string,
  participantId: string,
  query: z.infer<typeof participantResultsQuerySchema>,
) {
  await assertParticipantPageEnabled(organizationId, 'results');
  const activityFilter: Prisma.ActivityWhereInput = {
    ...(query.kind !== 'all' ? { kind: query.kind } : {}),
    ...(query.q ? { name: { contains: query.q, mode: 'insensitive' } } : {}),
  };
  const where: Prisma.ResultWhereInput = {
    organizationId,
    participantId,
    ...(Object.keys(activityFilter).length > 0 ? { activity: activityFilter } : {}),
  };

  const [total, rows] = await Promise.all([
    prisma.result.count({ where }),
    prisma.result.findMany({
      where,
      include: {
        activity: { select: { id: true, name: true, kind: true, code: true, settings: true } },
        attempt: {
          select: {
            id: true,
            startedAt: true,
            submittedAt: true,
            status: true,
            roundId: true,
            round: {
              select: {
                id: true,
                name: true,
                sortOrder: true,
                settings: true,
                durationMinutes: true,
                durationMode: true,
                perQuestionSeconds: true,
                presentation: true,
                passMode: true,
                passingPercent: true,
                passingScore: true,
              },
            },
          },
        },
      },
      ...prismaCursorArgs(query),
    }),
  ]);

  const { items, page } = buildPage(rows, query.limit, total);
  return listEnvelope(
    items.map((r) => {
      const published = r.releaseStatus === 'published';
      const quizSettings =
        r.activity.kind === 'quiz' ? parseQuizSettings(r.activity.settings) : null;
      const roundSettings =
        r.activity.kind === 'assessment' && r.attempt.round ? parseRoundRow(r.attempt.round) : null;
      const scoreOk = isQuizScoreVisible(quizSettings ?? roundSettings, published);
      return {
        id: r.id,
        activityId: r.activity.id,
        activityCode: r.activity.code,
        title: r.activity.name,
        kind: r.activity.kind,
        attemptId: r.attempt.id,
        roundId: r.attempt.roundId,
        roundName: r.attempt.round?.name ?? null,
        score: scoreOk ? toNumber(r.score) : null,
        maxScore: scoreOk ? toNumber(r.maxScore) : null,
        percent: scoreOk ? toNumber(r.percent) : null,
        passed: scoreOk ? r.passed : null,
        releaseStatus: r.releaseStatus,
        submittedAt: r.attempt.submittedAt ?? r.createdAt,
        durationMinutes:
          r.attempt.startedAt && r.attempt.submittedAt
            ? Math.max(
                1,
                Math.round(
                  (r.attempt.submittedAt.getTime() - r.attempt.startedAt.getTime()) / 60_000,
                ),
              )
            : null,
      };
    }),
    page,
  );
}

export async function getMyResult(organizationId: string, participantId: string, resultId: string) {
  await assertParticipantPageEnabled(organizationId, 'results');
  const result = await prisma.result.findFirst({
    where: { organizationId, id: resultId, participantId },
    include: {
      activity: true,
      attempt: {
        include: {
          responses: true,
        },
      },
    },
  });
  if (!result) throw notFound('Result not found.');

  const roundRow =
    result.activity.kind === 'assessment' && result.attempt.roundId
      ? await prisma.activityRound.findFirst({
          where: { organizationId, id: result.attempt.roundId },
          select: {
            settings: true,
            durationMinutes: true,
            durationMode: true,
            perQuestionSeconds: true,
            presentation: true,
            passMode: true,
            passingPercent: true,
            passingScore: true,
          },
        })
      : null;

  const versionIds = result.attempt.responses.map((r) => r.questionVersionId);
  const versions = await prisma.questionVersion.findMany({
    where: { organizationId, id: { in: versionIds } },
    include: {
      passage: { select: { body: true } },
      options: {
        orderBy: { sortOrder: 'asc' },
        select: {
          id: true,
          label: true,
          body: true,
          sortOrder: true,
          isCorrect: true,
          imageUrl: true,
        },
      },
    },
  });
  const byId = new Map(versions.map((v) => [v.id, v]));

  const quizSettings =
    result.activity.kind === 'quiz' ? parseQuizSettings(result.activity.settings) : null;
  const roundSettings = roundRow ? parseRoundRow(roundRow) : null;
  const releaseSettings = quizSettings ?? roundSettings;
  const published = result.releaseStatus === 'published';
  const scoreOk = isQuizScoreVisible(releaseSettings, published);
  const includeKeys = Boolean(
    scoreOk && (releaseSettings?.answersVisibleToParticipant ?? published),
  );

  const review = result.attempt.responses.map((response) => {
    const version = byId.get(response.questionVersionId);
    if (!version) {
      return {
        questionVersionId: response.questionVersionId,
        question: 'Question unavailable',
        options: [] as { label: string; body: string; imageUrl?: string }[],
        yourAnswer: response.answer,
        correct: null as boolean | null,
        correctLabels: [] as string[],
        explanation: null as string | null,
      };
    }
    const pts = toNumber(version.points);
    const earned = includeKeys
      ? scoreObjective(version.type, version.answerKey, response.answer, pts)
      : null;
    const correctLabels = includeKeys
      ? correctAnswerLabels(version.type, version.answerKey, version.options)
      : [];
    const key =
      version.answerKey &&
      typeof version.answerKey === 'object' &&
      !Array.isArray(version.answerKey)
        ? (version.answerKey as Record<string, unknown>)
        : {};
    const questionImageUrl =
      typeof key.questionImageUrl === 'string'
        ? key.questionImageUrl
        : typeof key.stemImageUrl === 'string'
          ? key.stemImageUrl
          : undefined;
    const passageText =
      version.passage?.body?.trim() ||
      (typeof key.passageText === 'string' ? key.passageText : undefined);
    return {
      questionVersionId: version.id,
      question: version.question,
      ...(passageText ? { passageText } : {}),
      ...(questionImageUrl ? { questionImageUrl } : {}),
      options: version.options.map((o) => ({
        label: o.label,
        body: o.body,
        ...(o.imageUrl ? { imageUrl: o.imageUrl } : {}),
        ...(includeKeys ? { isCorrect: o.isCorrect } : {}),
      })),
      yourAnswer: response.answer,
      correct: includeKeys ? (earned === null ? null : earned > 0) : null,
      correctLabels,
      explanation: includeKeys ? explanationFromAnswerKey(version.answerKey) : null,
    };
  });

  const attemptAllowance =
    result.activity.kind === 'quiz'
      ? await Promise.all([
          prisma.attempt.count({
            where: {
              organizationId,
              activityId: result.activity.id,
              participantId,
              status: { in: ['submitted', 'auto_submitted', 'abandoned'] },
            },
          }),
          prisma.reattemptGrant.count({
            where: {
              organizationId,
              activityId: result.activity.id,
              participantId,
              consumedAt: null,
            },
          }),
        ])
      : null;
  const roundAttemptsUsed = roundRow
    ? await prisma.attempt.count({
        where: {
          organizationId,
          activityId: result.activity.id,
          participantId,
          roundId: result.attempt.roundId,
          status: { in: ['submitted', 'auto_submitted', 'abandoned'] },
        },
      })
    : null;

  return {
    id: result.id,
    title: result.activity.name,
    kind: result.activity.kind,
    activityId: result.activity.id,
    attemptId: result.attempt.id,
    ...(attemptAllowance
      ? {
          attemptsUsed: attemptAllowance[0],
          maxAttempts: quizSettings?.maxAttempts ?? 1,
          extraAttempts: attemptAllowance[1],
        }
      : roundSettings
        ? {
            roundId: result.attempt.roundId,
            attemptsUsed: roundAttemptsUsed ?? 0,
            maxAttempts: roundSettings.maxAttempts,
          }
        : {}),
    score: scoreOk ? toNumber(result.score) : null,
    maxScore: scoreOk ? toNumber(result.maxScore) : null,
    percent: scoreOk ? toNumber(result.percent) : null,
    passed: scoreOk ? result.passed : null,
    releaseStatus: result.releaseStatus,
    endMessage: result.activity.endMessage ?? null,
    answersVisible: includeKeys,
    submittedAt: result.attempt.submittedAt ?? result.createdAt,
    questionCount:
      result.attempt.questionOrder.length > 0
        ? result.attempt.questionOrder.length
        : result.attempt.responses.length,
    review: includeKeys ? review : [],
  };
}
