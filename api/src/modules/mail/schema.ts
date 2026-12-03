import { z } from 'zod';

const providerSchema = z.enum(['microsoft', 'google', 'zoho']);
const zohoSchema = z.enum(['com', 'eu', 'in', 'com_au', 'jp', 'ca', 'sa']);

export const accountBodySchema = z
  .object({
    name: z.string().min(1).max(80),
    provider: providerSchema,
    clientId: z.string().min(1).max(200),
    clientSecret: z.string().min(1).max(500).optional(),
    tenantId: z.string().max(80).nullable().optional(),
    zohoDataCenter: zohoSchema.nullable().optional(),
    senderName: z.string().min(1).max(120),
    isDefault: z.boolean().optional(),
    enabled: z.boolean().optional(),
    secretExpiresOn: z
      .string()
      .regex(/^\d{4}-\d{2}-\d{2}$/)
      .nullable()
      .optional(),
  })
  .strict();

export const accountUpdateSchema = accountBodySchema.partial();

export const idParamSchema = z.object({ id: z.string().uuid() });

export const accountTestSchema = z
  .object({
    to: z.string().trim().email().max(320),
  })
  .strict();
