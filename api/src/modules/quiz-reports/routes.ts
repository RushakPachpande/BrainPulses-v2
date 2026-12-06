import { Router } from 'express';
import { xlsxImportUpload } from '../../lib/xlsx-upload.js';
import {
  requireAuth,
  requireOrgAccess,
  requireUser,
  withTenantContext,
} from '../../middleware/auth.js';
import { validate } from '../../middleware/validate.js';
import * as controller from './controller.js';
import {
  activityParamSchema,
  detailQuerySchema,
  quizOverviewQuerySchema,
  quizReportExportQuerySchema,
  quizReportQuerySchema,
  registrationParamSchema,
} from './schema.js';

export const quizReportsRouter = Router();

quizReportsRouter.use(requireAuth, requireUser, withTenantContext);

quizReportsRouter.get(
  '/overview',
  requireOrgAccess('view'),
  validate({ query: quizOverviewQuerySchema }),
  controller.overview,
);
quizReportsRouter.get(
  '/',
  requireOrgAccess('view'),
  validate({ query: quizReportQuerySchema }),
  controller.list,
);
quizReportsRouter.get(
  '/export',
  requireOrgAccess('view'),
  validate({ query: quizReportExportQuerySchema }),
  controller.download,
);
quizReportsRouter.get(
  '/registrations/:registrationId',
  requireOrgAccess('view'),
  validate({ params: registrationParamSchema, query: detailQuerySchema }),
  controller.detail,
);
quizReportsRouter.post(
  '/import',
  requireOrgAccess('edit'),
  xlsxImportUpload.single('file'),
  controller.importMarks,
);
quizReportsRouter.post(
  '/:activityId/publish',
  requireOrgAccess('full'),
  validate({ params: activityParamSchema }),
  controller.publish,
);
quizReportsRouter.post(
  '/:activityId/unpublish',
  requireOrgAccess('full'),
  validate({ params: activityParamSchema }),
  controller.unpublish,
);
