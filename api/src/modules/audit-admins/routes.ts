import { Router } from 'express';
import { requireAuth, requireRole, requireUser, withTenantContext } from '../../middleware/auth.js';
import { validate } from '../../middleware/validate.js';
import { confirmPasswordSchema } from '../../lib/verify-acting-password.js';
import { resetPasswordSchema } from '../users/schema.js';
import * as controller from './controller.js';
import {
  auditAdminListQuerySchema,
  createAuditAdminSchema,
  idParamSchema,
  updateAuditAdminSchema,
} from './schema.js';

export const auditAdminsRouter = Router();

auditAdminsRouter.use(requireAuth, requireUser, requireRole('audit_admin'), withTenantContext);

auditAdminsRouter.get('/', validate({ query: auditAdminListQuerySchema }), controller.list);
auditAdminsRouter.post('/', validate({ body: createAuditAdminSchema }), controller.create);
auditAdminsRouter.patch(
  '/:id',
  validate({ params: idParamSchema, body: updateAuditAdminSchema }),
  controller.update,
);
auditAdminsRouter.post(
  '/:id/password',
  validate({ params: idParamSchema, body: resetPasswordSchema }),
  controller.resetPassword,
);
auditAdminsRouter.delete(
  '/:id',
  validate({ params: idParamSchema, body: confirmPasswordSchema }),
  controller.remove,
);
