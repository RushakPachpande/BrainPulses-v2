import { Router } from 'express';
import {
  requireAuth,
  requireUser,
  requireKindAccess,
  requireOrgAccess,
  withTenantContext,
} from '../../middleware/auth.js';
import { confirmPasswordSchema } from '../../lib/verify-acting-password.js';
import { validate } from '../../middleware/validate.js';
import * as controller from './controller.js';
import {
  bankListQuerySchema,
  bankQuestionParamsSchema,
  bulkQuestionDeleteSchema,
  bulkQuestionStatusSchema,
  createBankSchema,
  createQuestionSchema,
  idParamSchema,
  updateBankSchema,
  updateQuestionSchema,
} from './schema.js';
import { bankImportUpload } from './upload.js';

export const banksRouter = Router();

banksRouter.use(requireAuth, requireUser, withTenantContext);

banksRouter.get(
  '/',
  requireKindAccess('view', 'query'),
  validate({ query: bankListQuerySchema }),
  controller.list,
);
banksRouter.get(
  '/:id',
  requireOrgAccess('view'),
  validate({ params: idParamSchema }),
  controller.get,
);
banksRouter.post(
  '/',
  requireKindAccess('edit', 'body'),
  validate({ body: createBankSchema }),
  controller.create,
);
banksRouter.patch(
  '/:id',
  requireOrgAccess('edit'),
  validate({ params: idParamSchema, body: updateBankSchema }),
  controller.update,
);
banksRouter.post(
  '/:id/questions',
  requireOrgAccess('edit'),
  validate({ params: idParamSchema, body: createQuestionSchema }),
  controller.createQuestion,
);
banksRouter.post(
  '/:id/questions/bulk-status',
  requireOrgAccess('edit'),
  validate({ params: idParamSchema, body: bulkQuestionStatusSchema }),
  controller.setQuestionsActive,
);
banksRouter.post(
  '/:id/questions/bulk-delete',
  requireOrgAccess('edit'),
  validate({ params: idParamSchema, body: bulkQuestionDeleteSchema }),
  controller.deleteQuestions,
);
banksRouter.get(
  '/:id/questions/sample.xlsx',
  requireOrgAccess('edit'),
  validate({ params: idParamSchema }),
  controller.sampleXlsx,
);
banksRouter.get(
  '/:id/questions/export.xlsx',
  requireOrgAccess('view'),
  validate({ params: idParamSchema }),
  controller.exportXlsx,
);
banksRouter.patch(
  '/:id/questions/:questionId',
  requireOrgAccess('edit'),
  validate({ params: bankQuestionParamsSchema, body: updateQuestionSchema }),
  controller.updateQuestion,
);
banksRouter.delete(
  '/:id/questions/:questionId',
  requireOrgAccess('edit'),
  validate({ params: bankQuestionParamsSchema, body: confirmPasswordSchema }),
  controller.deleteQuestion,
);
banksRouter.post(
  '/:id/import',
  requireOrgAccess('edit'),
  validate({ params: idParamSchema }),
  bankImportUpload.single('file'),
  controller.importQuestions,
);
