import { Router } from 'express';
import type { NextFunction, Request, Response } from 'express';
import { z } from 'zod';
import { badRequest, conflict, notFound } from '../../lib/errors.js';
import { prisma } from '../../lib/prisma.js';
import { mapStaffAuditRow, recordStaffAudit, staffAuditWhere } from '../../lib/staff-audit.js';
import { EXPORT_CAP, capExportRows } from '../../lib/staff-audit-core.js';
import {
  exportNotice,
  toCsv,
  toExcel,
  toHtml,
  toJson,
  toMarkdown,
  toPdf,
  toXml,
  toExportRows,
} from '../../lib/staff-audit-export.js';
import { applyStaffRollback, rollbackBlockReason } from '../../lib/staff-audit-rollback.js';
import { verifyActingUserPassword } from '../../lib/verify-acting-password.js';
import {
  requireAuth,
  requireRole,
  requireUser,
  userActor,
  withTenantContext,
} from '../../middleware/auth.js';
import { validate } from '../../middleware/validate.js';

export const staffAuditRouter = Router();

staffAuditRouter.use(requireAuth, requireUser, requireRole('super_admin'), withTenantContext);

const listSchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  q: z.string().trim().max(200).optional(),
  actorUserId: z.string().uuid().optional(),
  action: z.string().trim().max(80).optional(),
  targetType: z.string().trim().max(80).optional(),
  reversible: z.enum(['true', 'false']).optional(),
  from: z.string().trim().max(40).optional(),
  to: z.string().trim().max(40).optional(),
});

const exportSchema = listSchema.omit({ page: true, limit: true }).extend({
  format: z.enum(['csv', 'xlsx', 'pdf', 'json', 'xml', 'html', 'md']),
});

staffAuditRouter.get(
  '/',
  validate({ query: listSchema }),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const actor = userActor(req);
      const query = req.query as unknown as z.infer<typeof listSchema>;
      const where = staffAuditWhere(actor.organizationId, query);
      const [total, rows] = await Promise.all([
        prisma.staffAuditLog.count({ where }),
        prisma.staffAuditLog.findMany({
          where,
          orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
          skip: (query.page - 1) * query.limit,
          take: query.limit,
        }),
      ]);
      res.json({
        data: rows.map(mapStaffAuditRow),
        page: {
          page: query.page,
          limit: query.limit,
          total,
          pageCount: Math.max(1, Math.ceil(total / query.limit)),
        },
      });
    } catch (err) {
      next(err);
    }
  },
);

staffAuditRouter.get(
  '/export',
  validate({ query: exportSchema }),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const actor = userActor(req);
      const query = req.query as unknown as z.infer<typeof exportSchema>;
      const where = staffAuditWhere(actor.organizationId, query);
      const total = await prisma.staffAuditLog.count({ where });
      const found = await prisma.staffAuditLog.findMany({
        where,
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        take: EXPORT_CAP + 1,
      });
      const { rows, capped } = capExportRows(found);
      const notice = exportNotice(capped);
      const exported = toExportRows(rows);
      const filename = `staff-audit.${query.format === 'xlsx' ? 'xlsx' : query.format === 'md' ? 'md' : query.format}`;
      res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
      if (capped) res.setHeader('X-Export-Capped', 'true');

      if (query.format === 'json') {
        res.type('application/json').send(toJson(exported, notice, total));
        return;
      }
      if (query.format === 'xml') {
        res.type('application/xml').send(toXml(exported, notice));
        return;
      }
      if (query.format === 'html') {
        res.type('text/html').send(toHtml(exported, notice));
        return;
      }
      if (query.format === 'md') {
        res.type('text/markdown').send(toMarkdown(exported, notice));
        return;
      }
      if (query.format === 'csv') {
        res.type('text/csv').send(toCsv(exported, notice));
        return;
      }
      if (query.format === 'xlsx') {
        const buffer = await toExcel(exported, notice);
        res.type('application/vnd.openxmlformats-officedocument.spreadsheetml.sheet').send(buffer);
        return;
      }
      const pdf = await toPdf(exported, notice);
      res.type('application/pdf').send(pdf);
    } catch (err) {
      next(err);
    }
  },
);

staffAuditRouter.get(
  '/:id',
  validate({ params: z.object({ id: z.string().uuid() }) }),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const actor = userActor(req);
      const row = await prisma.staffAuditLog.findFirst({
        where: { organizationId: actor.organizationId, id: req.params.id as string },
      });
      if (!row) throw notFound('Audit event not found.');
      const block = await rollbackBlockReason(row);
      res.json({
        data: {
          ...mapStaffAuditRow(row),
          rollbackAvailable: block === null,
          rollbackBlock: block,
        },
      });
    } catch (err) {
      next(err);
    }
  },
);

const rollbackSchema = z.object({
  confirmation: z.string().optional(),
});

staffAuditRouter.post(
  '/:id/rollback',
  validate({
    params: z.object({ id: z.string().uuid() }),
    body: rollbackSchema,
  }),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const actor = userActor(req);
      const row = await prisma.staffAuditLog.findFirst({
        where: { organizationId: actor.organizationId, id: req.params.id as string },
      });
      if (!row) throw notFound('Audit event not found.');
      const password = (req.body as { confirmation?: string }).confirmation ?? '';
      if (!password.trim()) {
        await recordStaffAudit({
          organizationId: actor.organizationId,
          actorUserId: actor.userId,
          action: 'audit.rollback_denied',
          targetType: row.targetType,
          targetId: row.targetId,
          summary: 'Rollback denied because the password was empty.',
        });
        throw badRequest('Type your password to roll back.');
      }
      try {
        await verifyActingUserPassword(actor.userId, password);
      } catch (err) {
        await recordStaffAudit({
          organizationId: actor.organizationId,
          actorUserId: actor.userId,
          action: 'audit.rollback_denied',
          targetType: row.targetType,
          targetId: row.targetId,
          summary: 'Rollback denied because the password was wrong.',
        });
        throw err;
      }
      const result = await applyStaffRollback(row, { userId: actor.userId });
      if (!result.applied) throw conflict(result.reason);
      res.json({ data: { rolledBack: true } });
    } catch (err) {
      next(err);
    }
  },
);
