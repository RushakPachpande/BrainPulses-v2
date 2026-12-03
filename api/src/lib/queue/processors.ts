import { mkdir, readdir, readFile, stat, unlink, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { env } from '../../config/env.js';
import { sendSmsOtp } from '../twilio.js';
import type {
  AssessmentExportJob,
  ExportJobResult,
  ImportJobResult,
  JobPayload,
  JobResult,
  QuizExportJob,
  SpreadsheetImportJob,
} from './types.js';

async function ensureJobDir() {
  const dir = path.resolve(env.UPLOAD_DIR, 'temporary', 'jobs');
  await mkdir(dir, { recursive: true });
  return dir;
}

async function writeExportFile(
  jobId: string,
  fileName: string,
  contentType: string,
  body: Buffer | string,
): Promise<ExportJobResult> {
  const dir = await ensureJobDir();
  const safeName = fileName.replace(/[^\w.-]+/g, '_');
  const storagePath = path.join(dir, `${jobId}-${safeName}`);
  await writeFile(storagePath, body);
  return { kind: 'export', fileName: safeName, contentType, storagePath };
}

async function processQuizExport(jobId: string, data: QuizExportJob): Promise<ExportJobResult> {
  const { buildReportWorkbook, reportFileBase } =
    await import('../../modules/quiz-reports/export.js');
  const service = await import('../../modules/quiz-reports/service.js');
  const exported = await service.exportQuizReportRows(data.organizationId, data.actor, {
    ...data.query,
    includeAbsent: data.includeAbsent,
  } as never);
  const base = reportFileBase(exported.quizName);
  const buffer = await buildReportWorkbook(exported.rows, exported.context);
  return writeExportFile(
    jobId,
    `${base}.xlsx`,
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    buffer,
  );
}

async function processAssessmentExport(
  jobId: string,
  data: AssessmentExportJob,
): Promise<ExportJobResult> {
  const { assessmentFileBase, buildAssessmentWorkbook } =
    await import('../../modules/assessment-reports/export.js');
  const service = await import('../../modules/assessment-reports/service.js');
  const exported = await service.exportAssessmentRows(data.organizationId, data.actor, {
    ...data.query,
    includeAbsent: data.includeAbsent,
  } as never);
  const base = assessmentFileBase(exported.assessmentName);
  const buffer = await buildAssessmentWorkbook(exported.rows, exported.context);
  return writeExportFile(
    jobId,
    `${base}.xlsx`,
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    buffer,
  );
}

async function processImport(data: SpreadsheetImportJob): Promise<ImportJobResult> {
  const buffer = await readFile(data.tempPath);
  try {
    if (data.type === 'import.participants') {
      const service = await import('../../modules/participants/service.js');
      const result = await service.importParticipantsFile(data.organizationId, data.userId, {
        buffer,
        originalname: data.originalname,
      });
      return { kind: 'import', data: result };
    }
    if (data.type === 'import.bank-questions') {
      if (!data.bankId) throw new Error('bankId is required for bank question import.');
      if (!data.actor) throw new Error('actor is required for bank question import.');
      const service = await import('../../modules/banks/service.js');
      const result = await service.importQuestionsFile(
        data.organizationId,
        data.userId,
        {
          role: data.actor.role,
          assessmentAccess: data.actor.assessmentAccess,
          quizAccess: data.actor.quizAccess,
        },
        data.bankId,
        {
          buffer,
          originalname: data.originalname,
          mimetype:
            data.mimetype ?? 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        },
        data.idempotencyKey,
      );
      return { kind: 'import', data: result };
    }
    throw new Error(`Unknown import type: ${(data as SpreadsheetImportJob).type}`);
  } finally {
    await unlink(data.tempPath).catch(() => undefined);
  }
}

export async function processJobPayload(
  payload: JobPayload,
  jobId = `inline-${Date.now()}`,
): Promise<JobResult> {
  switch (payload.type) {
    case 'sms.otp':
      await sendSmsOtp(payload.phone, payload.otp);
      return { kind: 'sms', sent: true };
    case 'report.quiz-export':
      return processQuizExport(jobId, payload);
    case 'report.assessment-export':
      return processAssessmentExport(jobId, payload);
    case 'import.participants':
    case 'import.bank-questions':
      return processImport(payload);
    case 'mail.registration': {
      const { deliverRegistrationEmail, markMailLogFailed } =
        await import('../../modules/mail/deliver.js');
      const { RetryableMailError } = await import('../../modules/mail/oauth.js');
      try {
        const outcome = await deliverRegistrationEmail(payload.logId, payload.organizationId);
        return { kind: 'mail', status: outcome.status === 'sent' ? 'sent' : outcome.status };
      } catch (err) {
        if (err instanceof RetryableMailError) throw err;
        const reason = err instanceof Error ? err.message : 'Send failed.';
        await markMailLogFailed(payload.logId, payload.organizationId, reason).catch(
          () => undefined,
        );
        return { kind: 'mail', status: 'failed' };
      }
    }
    default: {
      const _exhaustive: never = payload;
      throw new Error(`Unhandled job type: ${JSON.stringify(_exhaustive)}`);
    }
  }
}

/** Persist an uploaded spreadsheet under temporary/jobs for a worker to consume. */
export async function writeImportTempFile(
  jobKey: string,
  originalname: string,
  buffer: Buffer,
): Promise<string> {
  const dir = await ensureJobDir();
  const ext = path.extname(originalname) || '.xlsx';
  const tempPath = path.join(dir, `import-${jobKey}${ext}`);
  await writeFile(tempPath, buffer);
  return tempPath;
}

const DAY_MS = 24 * 60 * 60 * 1000;

/** Delete job files older than a day. A fresh export stays until the next sweep. */
export async function sweepJobTempFiles(options?: {
  dir?: string;
  olderThanMs?: number;
  now?: number;
}): Promise<number> {
  const dir = options?.dir ?? path.resolve(env.UPLOAD_DIR, 'temporary', 'jobs');
  const olderThanMs = options?.olderThanMs ?? DAY_MS;
  const now = options?.now ?? Date.now();
  let names: string[];
  try {
    names = await readdir(dir);
  } catch (err) {
    const code = err && typeof err === 'object' && 'code' in err ? err.code : undefined;
    if (code === 'ENOENT') return 0;
    throw err;
  }

  let removed = 0;
  for (const name of names) {
    const full = path.join(dir, name);
    try {
      const info = await stat(full);
      if (!info.isFile()) continue;
      if (now - info.mtimeMs < olderThanMs) continue;
      await unlink(full);
      removed += 1;
    } catch (err) {
      const code = err && typeof err === 'object' && 'code' in err ? err.code : undefined;
      if (code === 'ENOENT') continue;
      const message = err instanceof Error ? err.message : String(err);
      console.warn('[worker] temp sweep', message);
    }
  }
  return removed;
}
