import type { NextFunction, Request, Response } from 'express';
import { badRequest } from '../../lib/errors.js';
import { verifyActingUserPassword } from '../../lib/verify-acting-password.js';
import { userActor } from '../../middleware/auth.js';
import * as service from './service.js';

export async function list(req: Request, res: Response, next: NextFunction) {
  try {
    const actor = userActor(req);
    res.json(await service.listBanks(actor.organizationId, req.query as never));
  } catch (err) {
    next(err);
  }
}

export async function get(req: Request, res: Response, next: NextFunction) {
  try {
    const actor = userActor(req);
    res.json({
      data: await service.getBank(actor.organizationId, req.params.id as string, actor),
    });
  } catch (err) {
    next(err);
  }
}

export async function create(req: Request, res: Response, next: NextFunction) {
  try {
    const actor = userActor(req);
    const data = await service.createBank(actor.organizationId, actor.userId, actor, req.body);
    res.status(201).json({ data });
  } catch (err) {
    next(err);
  }
}

export async function update(req: Request, res: Response, next: NextFunction) {
  try {
    const actor = userActor(req);
    const data = await service.updateBank(
      actor.organizationId,
      actor.userId,
      actor,
      req.params.id as string,
      req.body,
    );
    res.json({ data });
  } catch (err) {
    next(err);
  }
}

export async function createQuestion(req: Request, res: Response, next: NextFunction) {
  try {
    const actor = userActor(req);
    const data = await service.createQuestion(
      actor.organizationId,
      actor.userId,
      actor,
      req.params.id as string,
      req.body,
    );
    res.status(201).json({ data });
  } catch (err) {
    next(err);
  }
}

export async function updateQuestion(req: Request, res: Response, next: NextFunction) {
  try {
    const actor = userActor(req);
    const data = await service.updateQuestion(
      actor.organizationId,
      actor.userId,
      actor,
      req.params.id as string,
      req.params.questionId as string,
      req.body,
    );
    res.json({ data });
  } catch (err) {
    next(err);
  }
}

export async function setQuestionsActive(req: Request, res: Response, next: NextFunction) {
  try {
    const actor = userActor(req);
    const data = await service.setBankQuestionsActive(
      actor.organizationId,
      actor.userId,
      actor,
      req.params.id as string,
      req.body,
    );
    res.json({ data });
  } catch (err) {
    next(err);
  }
}

export async function deleteQuestion(req: Request, res: Response, next: NextFunction) {
  try {
    const actor = userActor(req);
    await verifyActingUserPassword(actor.userId, req.body.password as string);
    await service.deleteBankQuestion(
      actor.organizationId,
      actor.userId,
      actor,
      req.params.id as string,
      req.params.questionId as string,
    );
    res.status(204).send();
  } catch (err) {
    next(err);
  }
}

export async function deleteQuestions(req: Request, res: Response, next: NextFunction) {
  try {
    const actor = userActor(req);
    await verifyActingUserPassword(actor.userId, req.body.password as string);
    const data = await service.deleteBankQuestions(
      actor.organizationId,
      actor.userId,
      actor,
      req.params.id as string,
      req.body,
    );
    res.json({ data });
  } catch (err) {
    next(err);
  }
}

export async function importQuestions(req: Request, res: Response, next: NextFunction) {
  try {
    const actor = userActor(req);
    const bankId = req.params.id as string;
    const idempotencyKey = req.header('idempotency-key') ?? undefined;
    const file = req.file;

    if (!file) {
      throw badRequest(
        'Upload an Excel (.xlsx) file in the multipart field “file”. Download Sample Excel for the correct template.',
      );
    }

    const { randomUUID } = await import('node:crypto');
    const { enqueueJob } = await import('../../lib/queue/queues.js');
    const { writeImportTempFile } = await import('../../lib/queue/processors.js');
    const { bankQuestionImportEnqueueOptions } = await import('./import-job.js');
    const jobKey = randomUUID();
    const tempPath = await writeImportTempFile(jobKey, file.originalname, file.buffer);
    const enqueued = await enqueueJob(
      'import.bank-questions',
      {
        type: 'import.bank-questions',
        organizationId: actor.organizationId,
        userId: actor.userId,
        actor: {
          role: actor.role,
          assessmentAccess: actor.assessmentAccess,
          quizAccess: actor.quizAccess,
        },
        bankId,
        idempotencyKey,
        tempPath,
        originalname: file.originalname,
        mimetype: file.mimetype,
        requestId: req.requestId,
      },
      bankQuestionImportEnqueueOptions(bankId, idempotencyKey),
    );
    if (enqueued.status === 'completed' && enqueued.result?.kind === 'import') {
      res.json({ data: enqueued.result.data });
      return;
    }
    res.status(202).json({
      data: { jobId: enqueued.jobId, status: 'queued' },
    });
  } catch (err) {
    next(err);
  }
}

/** @deprecated Prefer importQuestions — kept name for older OpenAPI refs. */
export const importCsv = importQuestions;

export async function sampleXlsx(req: Request, res: Response, next: NextFunction) {
  try {
    const actor = userActor(req);
    const { buffer, filename } = await service.sampleQuestionsWorkbook(
      actor.organizationId,
      actor,
      req.params.id as string,
    );
    res.setHeader(
      'Content-Type',
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    );
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    res.send(buffer);
  } catch (err) {
    next(err);
  }
}

export async function exportXlsx(req: Request, res: Response, next: NextFunction) {
  try {
    const actor = userActor(req);
    const buffer = await service.exportQuestionsWorkbook(
      actor.organizationId,
      actor.userId,
      actor,
      req.params.id as string,
    );
    res.setHeader(
      'Content-Type',
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    );
    res.setHeader('Content-Disposition', 'attachment; filename="brainpulses-question-export.xlsx"');
    res.send(buffer);
  } catch (err) {
    next(err);
  }
}
