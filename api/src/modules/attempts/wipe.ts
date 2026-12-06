import type { AccessLevel, ActivityKind, MembershipRole } from '#prisma';
import { badRequest } from '../../lib/errors.js';
import { prisma } from '../../lib/prisma.js';
import { assertActivityAccess } from '../activities/service.js';

export type WipeActor = {
  userId: string;
  role: MembershipRole;
  assessmentAccess: AccessLevel;
  quizAccess: AccessLevel;
};

/** Extended Prisma client used inside `$transaction` callbacks. */
type Tx = Parameters<Parameters<typeof prisma.$transaction>[0]>[0];

/**
 * Deletes all attempts for a participant on an activity (quiz) or round (assessment),
 * cascading responses/results, and clearing quiz reattempt grants.
 */
export async function wipeParticipantActivityAttempts(
  tx: Tx,
  input: {
    organizationId: string;
    activityId: string;
    participantId: string;
    attemptId: string;
    roundId: string | null;
    activityKind: ActivityKind;
    resultId?: string | null;
    /** `one` removes only this attempt. `round` clears every attempt on the quiz or round. */
    scope?: 'one' | 'round';
  },
): Promise<number> {
  const isQuiz = input.activityKind === 'quiz';
  const scope = input.scope ?? 'round';
  if (scope === 'one') {
    const target = await tx.attempt.findFirst({
      where: { organizationId: input.organizationId, id: input.attemptId },
      select: { id: true, isAuthoritative: true },
    });
    if (!target) return 0;
    await tx.attempt.delete({ where: { id: target.id } });
    if (target.isAuthoritative) {
      const next = await tx.attempt.findFirst({
        where: {
          organizationId: input.organizationId,
          activityId: input.activityId,
          participantId: input.participantId,
          ...(isQuiz || !input.roundId ? {} : { roundId: input.roundId }),
          status: { in: ['submitted', 'auto_submitted'] },
          disqualified: false,
        },
        orderBy: [{ submittedAt: 'desc' }, { createdAt: 'desc' }],
        select: { id: true },
      });
      if (next) {
        await tx.attempt.update({
          where: { id: next.id },
          data: { isAuthoritative: true },
        });
      }
    }
    return 1;
  }

  const removed = await tx.attempt.deleteMany({
    where: {
      organizationId: input.organizationId,
      activityId: input.activityId,
      participantId: input.participantId,
      ...(isQuiz ? {} : input.roundId ? { roundId: input.roundId } : { id: input.attemptId }),
    },
  });

  await tx.attempt.deleteMany({
    where: { organizationId: input.organizationId, id: input.attemptId },
  });

  await tx.result.deleteMany({
    where: {
      organizationId: input.organizationId,
      activityId: input.activityId,
      participantId: input.participantId,
      ...(isQuiz ? {} : input.resultId ? { id: input.resultId } : {}),
    },
  });

  if (isQuiz) {
    await tx.reattemptGrant.deleteMany({
      where: {
        organizationId: input.organizationId,
        activityId: input.activityId,
        participantId: input.participantId,
      },
    });
  }

  const leftoverOpen = await tx.attempt.count({
    where: {
      organizationId: input.organizationId,
      activityId: input.activityId,
      participantId: input.participantId,
      status: 'in_progress',
      ...(isQuiz ? {} : input.roundId ? { roundId: input.roundId } : {}),
    },
  });
  if (leftoverOpen > 0) {
    throw badRequest('Could not clear all open attempts for this participant.');
  }

  return removed.count;
}

export function assertCanWipeActivity(actor: WipeActor, kind: ActivityKind): void {
  assertActivityAccess(actor.role, actor.assessmentAccess, actor.quizAccess, kind, 'full');
}
