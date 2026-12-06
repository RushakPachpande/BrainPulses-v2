import type { NextFunction, Request, Response } from 'express';
import { badRequest } from '../../lib/errors.js';
import { importReportMarks, requireImportActivityId } from '../../lib/report-marks-import.js';
import { userActor } from '../../middleware/auth.js';
import { parseAssessmentColumns } from './export.js';
import * as service from './service.js';

function actorOf(req: Request) {
  const actor = userActor(req);
  return {
    userId: actor.userId,
    role: actor.role,
    assessmentAccess: actor.assessmentAccess,
    quizAccess: actor.quizAccess,
  };
}

export async function overview(req: Request, res: Response, next: NextFunction) {
  try {
    const actor = userActor(req);
    res.json({
      data: await service.listAssessmentReportOverview(
        actor.organizationId,
        actorOf(req),
        req.query as never,
      ),
    });
  } catch (err) {
    next(err);
  }
}

export async function list(req: Request, res: Response, next: NextFunction) {
  try {
    const actor = userActor(req);
    res.json({
      data: await service.listAssessmentReports(
        actor.organizationId,
        actorOf(req),
        req.query as never,
      ),
    });
  } catch (err) {
    next(err);
  }
}

export async function detail(req: Request, res: Response, next: NextFunction) {
  try {
    const actor = userActor(req);
    const query = req.query as { roundId?: string; attemptId?: string };
    res.json({
      data: await service.getAssessmentReportDetail(
        actor.organizationId,
        actorOf(req),
        req.params.registrationId as string,
        query.roundId ?? '',
        query.attemptId,
      ),
    });
  } catch (err) {
    next(err);
  }
}

export async function download(req: Request, res: Response, next: NextFunction) {
  try {
    const actor = userActor(req);
    const query = req.query as unknown as {
      columns: string;
      format: 'xlsx';
      includeAbsent: 'true' | 'false';
      q: string;
      activityId?: string;
      roundId?: string;
      activityStatus: 'any' | 'active' | 'expired' | 'inactive';
      attemptStatus: 'any' | 'completed' | 'in_progress' | 'not_started';
      autoSubmitted: 'any' | 'yes' | 'no';
      sort: 'submitted';
      dir: 'asc' | 'desc';
    };
    const columns = parseAssessmentColumns(query.columns);
    if (columns.length === 0) throw badRequest('Choose at least one column.');
    const { enqueueJob } = await import('../../lib/queue/queues.js');
    const { respondExportOrAck } = await import('../../lib/queue/respond-export.js');
    const enqueued = await enqueueJob('report.assessment-export', {
      type: 'report.assessment-export',
      organizationId: actor.organizationId,
      actor: actorOf(req),
      query: query as unknown as Record<string, unknown>,
      columns,
      format: 'xlsx',
      includeAbsent: query.includeAbsent === 'true',
      requestId: req.requestId,
    });
    await respondExportOrAck(res, enqueued);
  } catch (err) {
    next(err);
  }
}

export async function importMarks(req: Request, res: Response, next: NextFunction) {
  try {
    const actor = userActor(req);
    const file = req.file;
    if (!file) throw badRequest('Upload the report Excel file in the multipart field “file”.');
    const activityId = requireImportActivityId(req.body?.activityId, 'assessment');
    const data = await importReportMarks(actor.organizationId, file.buffer, {
      kind: 'assessment',
      activityId,
    });
    res.json({ data });
  } catch (err) {
    next(err);
  }
}

export async function publish(req: Request, res: Response, next: NextFunction) {
  try {
    const actor = userActor(req);
    const data = await service.publishRoundResults(
      actor.organizationId,
      actorOf(req),
      req.params.roundId as string,
    );
    res.json({ data });
  } catch (err) {
    next(err);
  }
}

export async function unpublish(req: Request, res: Response, next: NextFunction) {
  try {
    const actor = userActor(req);
    const data = await service.unpublishRoundResults(
      actor.organizationId,
      actorOf(req),
      req.params.roundId as string,
    );
    res.json({ data });
  } catch (err) {
    next(err);
  }
}
