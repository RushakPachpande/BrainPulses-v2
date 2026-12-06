import { z } from 'zod';
import { confirmPasswordSchema } from '../../lib/verify-acting-password.js';

export const attemptIdParamSchema = z.object({ id: z.string().uuid() });

export const disqualifyBodySchema = z
  .object({
    note: z.string().trim().max(500).optional(),
  })
  .strict();

export const grantReattemptBodySchema = z
  .object({
    participantId: z.string().uuid(),
    mode: z.enum(['continue', 'restart']),
    note: z.string().trim().max(500).optional(),
  })
  .strict();

export const activityIdParamSchema = z.object({ id: z.string().uuid() });

export const deleteAttemptBodySchema = confirmPasswordSchema.extend({
  scope: z.enum(['one', 'round']).default('round'),
});
