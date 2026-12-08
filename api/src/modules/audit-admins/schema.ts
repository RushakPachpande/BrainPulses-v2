import { z } from 'zod';
import { listQuerySchema } from '../../lib/pagination.js';

export const auditAdminListQuerySchema = listQuerySchema.extend({
  status: z.enum(['active', 'inactive', 'all']).default('all'),
});

export const createAuditAdminSchema = z
  .object({
    name: z.string().trim().min(1).max(200),
    email: z.string().email(),
    password: z.string().min(8).max(128),
    isActive: z.boolean().optional().default(true),
  })
  .strict();

export const updateAuditAdminSchema = z
  .object({
    name: z.string().trim().min(1).max(200).optional(),
    email: z.string().email().optional(),
    isActive: z.boolean().optional(),
  })
  .strict()
  .refine((value) => Object.keys(value).length > 0, { message: 'No changes to save.' });

export const idParamSchema = z.object({ id: z.string().uuid() });
