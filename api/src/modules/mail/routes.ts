import { Router } from 'express';
import type { NextFunction, Request, Response } from 'express';
import { env } from '../../config/env.js';
import {
  requireAuth,
  requireOrgAccess,
  requireUser,
  userActor,
  withTenantContext,
} from '../../middleware/auth.js';
import { validate } from '../../middleware/validate.js';
import {
  confirmPasswordSchema,
  verifyActingUserPassword,
} from '../../lib/verify-acting-password.js';
import * as accounts from './accounts.js';
import {
  accountBodySchema,
  accountTestSchema,
  accountUpdateSchema,
  idParamSchema,
} from './schema.js';

export const emailAccountsRouter = Router();

emailAccountsRouter.get(
  '/oauth/callback',
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const target = await accounts.completeConnect(
        new URL(req.originalUrl, env.API_PUBLIC_URL.replace(/\/$/, '')),
      );
      res.redirect(303, target);
    } catch (err) {
      next(err);
    }
  },
);

emailAccountsRouter.use(requireAuth, requireUser, withTenantContext);

emailAccountsRouter.get('/', requireOrgAccess('full'), async (req, res, next) => {
  try {
    const actor = userActor(req);
    res.json({ data: await accounts.listAccounts(actor.organizationId) });
  } catch (err) {
    next(err);
  }
});

emailAccountsRouter.post(
  '/',
  requireOrgAccess('full'),
  validate({ body: accountBodySchema }),
  async (req, res, next) => {
    try {
      const actor = userActor(req);
      const data = await accounts.createAccount(actor.organizationId, actor.userId, req.body);
      res.status(201).json({ data });
    } catch (err) {
      next(err);
    }
  },
);

emailAccountsRouter.put(
  '/:id',
  requireOrgAccess('full'),
  validate({ params: idParamSchema, body: accountUpdateSchema }),
  async (req, res, next) => {
    try {
      const actor = userActor(req);
      const data = await accounts.updateAccount(
        actor.organizationId,
        actor.userId,
        req.params.id as string,
        req.body,
      );
      res.json({ data });
    } catch (err) {
      next(err);
    }
  },
);

emailAccountsRouter.delete(
  '/:id',
  requireOrgAccess('full'),
  validate({ params: idParamSchema, body: confirmPasswordSchema }),
  async (req, res, next) => {
    try {
      const actor = userActor(req);
      await verifyActingUserPassword(actor.userId, req.body.password as string);
      const data = await accounts.deleteAccount(
        actor.organizationId,
        actor.userId,
        req.params.id as string,
      );
      res.json({ data });
    } catch (err) {
      next(err);
    }
  },
);

emailAccountsRouter.post(
  '/:id/connect',
  requireOrgAccess('full'),
  validate({ params: idParamSchema }),
  async (req, res, next) => {
    try {
      const actor = userActor(req);
      const data = await accounts.beginConnect(
        actor.organizationId,
        actor.userId,
        req.params.id as string,
      );
      res.json({ data });
    } catch (err) {
      next(err);
    }
  },
);

emailAccountsRouter.post(
  '/:id/test',
  requireOrgAccess('full'),
  validate({ params: idParamSchema, body: accountTestSchema }),
  async (req, res, next) => {
    try {
      const actor = userActor(req);
      const data = await accounts.sendTest(
        actor.organizationId,
        req.params.id as string,
        req.body.to as string,
      );
      res.json({ data });
    } catch (err) {
      next(err);
    }
  },
);
