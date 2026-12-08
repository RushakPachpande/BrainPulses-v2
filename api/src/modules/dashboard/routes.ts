import { Router } from 'express';
import type { NextFunction, Request, Response } from 'express';
import {
  requireAuth,
  requireUser,
  requireOrgAccess,
  userActor,
  withTenantContext,
} from '../../middleware/auth.js';
import { filterDashboardSummary, getDashboardSummary } from './service.js';

export const dashboardRouter = Router();

dashboardRouter.use(requireAuth, requireUser, withTenantContext);

dashboardRouter.get(
  '/summary',
  requireOrgAccess('view'),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const actor = userActor(req);
      const summary = await getDashboardSummary(actor.organizationId);
      const data = filterDashboardSummary(summary, actor);
      res.json({ data });
    } catch (err) {
      next(err);
    }
  },
);
