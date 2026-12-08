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
    /** Optional; defaults to the account name. Providers often show the mailbox display name anyway. */
    senderName: z.string().max(120).optional(),
    isDefault: z.boolean().optional(),
    enabled: z.boolean().optional(),
  })
  .strict();

export const accountUpdateSchema = accountBodySchema.partial();

export const idParamSchema = z.object({ id: z.string().uuid() });

export const accountTestSchema = z
  .object({
    to: z.string().trim().email().max(320),
  })
  .strict();

export const templateBodySchema = z
  .object({
    name: z.string().min(1).max(120),
    html: z.string().min(1).max(200_000),
  })
  .strict();

export const templateUpdateSchema = templateBodySchema.partial();

export const templateTestSchema = z
  .object({
    to: z.string().trim().email().max(320),
    html: z.string().trim().min(1).max(200_000),
    subject: z.string().trim().min(1).max(160).optional(),
    formId: z.string().uuid().nullable().optional(),
  })
  .strict();
