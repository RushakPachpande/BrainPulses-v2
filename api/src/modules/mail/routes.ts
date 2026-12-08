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
import * as deliver from './deliver.js';
import * as templates from './templates.js';
import {
  accountBodySchema,
  accountTestSchema,
  accountUpdateSchema,
  idParamSchema,
  templateBodySchema,
  templateTestSchema,
  templateUpdateSchema,
} from './schema.js';

export const emailAccountsRouter = Router();
export const emailTemplatesRouter = Router();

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

emailTemplatesRouter.use(requireAuth, requireUser, withTenantContext);

emailTemplatesRouter.post(
  '/test',
  requireOrgAccess('full'),
  validate({ body: templateTestSchema }),
  async (req, res, next) => {
    try {
      const actor = userActor(req);
      const data = await deliver.sendTemplateTest(actor.organizationId, req.body);
      res.json({ data });
    } catch (err) {
      next(err);
    }
  },
);

emailTemplatesRouter.get('/', requireOrgAccess('full'), async (req, res, next) => {
  try {
    const actor = userActor(req);
    res.json({ data: await templates.listTemplates(actor.organizationId) });
  } catch (err) {
    next(err);
  }
});

emailTemplatesRouter.get(
  '/:id',
  requireOrgAccess('full'),
  validate({ params: idParamSchema }),
  async (req, res, next) => {
    try {
      const actor = userActor(req);
      res.json({
        data: await templates.getTemplate(actor.organizationId, req.params.id as string),
      });
    } catch (err) {
      next(err);
    }
  },
);

emailTemplatesRouter.post(
  '/',
  requireOrgAccess('full'),
  validate({ body: templateBodySchema }),
  async (req, res, next) => {
    try {
      const actor = userActor(req);
      const data = await templates.createTemplate(actor.organizationId, actor.userId, req.body);
      res.status(201).json({ data });
    } catch (err) {
      next(err);
    }
  },
);

emailTemplatesRouter.put(
  '/:id',
  requireOrgAccess('full'),
  validate({ params: idParamSchema, body: templateUpdateSchema }),
  async (req, res, next) => {
    try {
      const actor = userActor(req);
      const data = await templates.updateTemplate(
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

emailTemplatesRouter.delete(
  '/:id',
  requireOrgAccess('full'),
  validate({ params: idParamSchema, body: confirmPasswordSchema }),
  async (req, res, next) => {
    try {
      const actor = userActor(req);
      await verifyActingUserPassword(actor.userId, req.body.password as string);
      const data = await templates.deleteTemplate(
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
