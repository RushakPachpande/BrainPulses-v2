import type { NextFunction, Request, Response } from 'express';
import { badRequest } from '../../lib/errors.js';
import { userActor } from '../../middleware/auth.js';
import { importReportMarks, requireImportActivityId } from '../../lib/report-marks-import.js';
import { parseExportColumns } from './export.js';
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
    const query = req.query as unknown as {
      q: string;
      quizStatus: Array<'active' | 'expired' | 'inactive'>;
      activityId?: string;
      page: number;
      pageSize: number;
    };
    res.json({
      data: await service.listQuizReportOverview(actor.organizationId, actorOf(req), {
        q: query.q,
        activityStatus: query.quizStatus,
        activityId: query.activityId,
        page: query.page,
        pageSize: query.pageSize,
      }),
    });
  } catch (err) {
    next(err);
  }
}

export async function list(req: Request, res: Response, next: NextFunction) {
  try {
    const actor = userActor(req);
    const query = req.query as never;
    res.json({
      data: await service.listQuizReports(actor.organizationId, actorOf(req), query),
    });
  } catch (err) {
    next(err);
  }
}

export async function detail(req: Request, res: Response, next: NextFunction) {
  try {
    const actor = userActor(req);
    const query = req.query as { attemptId?: string };
    res.json({
      data: await service.getQuizReportDetail(
        actor.organizationId,
        actorOf(req),
        req.params.registrationId as string,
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
      contestId?: string;
      activityId?: string;
      quizStatus: 'any' | 'active' | 'expired' | 'inactive';
      attemptStatus: 'any' | 'completed' | 'in_progress' | 'not_started';
      autoSubmitted: 'any' | 'yes' | 'no';
      sort: 'code';
      dir: 'asc' | 'desc';
    };
    const columns = parseExportColumns(query.columns);
    if (columns.length === 0) throw badRequest('Choose at least one column.');
    const { enqueueJob } = await import('../../lib/queue/queues.js');
    const { respondExportOrAck } = await import('../../lib/queue/respond-export.js');
    const enqueued = await enqueueJob('report.quiz-export', {
      type: 'report.quiz-export',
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
    const activityId = requireImportActivityId(req.body?.activityId, 'quiz');
    const data = await importReportMarks(actor.organizationId, file.buffer, {
      kind: 'quiz',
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
    const data = await service.publishQuizResults(
      actor.organizationId,
      actorOf(req),
      req.params.activityId as string,
    );
    res.json({ data });
  } catch (err) {
    next(err);
  }
}

export async function unpublish(req: Request, res: Response, next: NextFunction) {
  try {
    const actor = userActor(req);
    const data = await service.unpublishQuizResults(
      actor.organizationId,
      actorOf(req),
      req.params.activityId as string,
    );
    res.json({ data });
  } catch (err) {
    next(err);
  }
}
