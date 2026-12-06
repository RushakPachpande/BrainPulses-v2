import type { CellValue, Worksheet } from 'exceljs';
import { z } from 'zod';
import { badRequest } from './errors.js';
import { loadWorkbook } from './excel-workbook.js';
import { prisma } from './prisma.js';
import { parseQuizSettings } from './quiz-settings.js';
import { IMPORT_KEYS_SHEET } from './report-workbook.js';
import { meetsPassRule } from './round-settings.js';
import { parseRoundRow } from './round-unlock.js';
import {
  hasSubmittedAnswer,
  scoreObjective,
  tallyAttemptScore,
  toNumber,
} from '../modules/attempts/scoring.js';

export type ParsedMark = {
  attemptId: string;
  questionVersionId: string;
  awarded: number | null;
  q: number;
  sheetName: string;
  /** Null when the file has no Activity ID column (an older download). */
  activityId: string | null;
  roundId: string | null;
};

export type MarksTarget = {
  kind: 'quiz' | 'assessment';
  activityId: string;
  activityName: string;
  rounds: { id: string; name: string }[];
};

export type MarksAttempt = {
  id: string;
  activityId: string;
  activityName: string;
  kind: 'quiz' | 'assessment';
  roundId: string | null;
  roundName: string | null;
};

const activityIdSchema = z.string().uuid();

export function requireImportActivityId(value: unknown, kind: 'quiz' | 'assessment'): string {
  const parsed = activityIdSchema.safeParse(value);
  if (!parsed.success) {
    throw badRequest(
      kind === 'quiz'
        ? 'Choose a quiz before uploading the file.'
        : 'Choose an assessment before uploading the file.',
    );
  }
  return parsed.data;
}

/** Rejects the whole file when any attempt or sheet belongs somewhere else. Writes nothing. */
export function assertMarksMatchTarget(
  marks: ParsedMark[],
  target: MarksTarget,
  attempts: MarksAttempt[],
): void {
  const facts = new Map(attempts.map((attempt) => [attempt.id, attempt]));
  const attemptIds = [...new Set(marks.map((mark) => mark.attemptId))];
  for (const attemptId of attemptIds) {
    const fact = facts.get(attemptId);
    if (!fact) throw badRequest(`Attempt ${attemptId} was not found.`);
    const rows = marks.filter((mark) => mark.attemptId === attemptId);
    const stamped = rows.filter((mark) => mark.activityId != null);
    if (stamped.length > 0 && stamped.length !== rows.length) {
      throw badRequest(`ImportKeys is missing Activity ID for attempt ${attemptId}.`);
    }
    if (stamped.length > 0) {
      const activityIds = new Set(stamped.map((mark) => mark.activityId));
      const roundIds = new Set(stamped.map((mark) => mark.roundId ?? ''));
      if (activityIds.size !== 1 || roundIds.size !== 1) {
        throw badRequest(`Attempt ${attemptId} lists more than one activity or round.`);
      }
      const activityId = stamped[0]?.activityId ?? '';
      const roundId = stamped[0]?.roundId ?? null;
      if (!activityId) {
        throw badRequest(`ImportKeys is missing Activity ID for attempt ${attemptId}.`);
      }
      if (activityId !== fact.activityId || roundId !== (fact.roundId ?? null)) {
        throw badRequest(
          `Attempt ${attemptId} does not match the downloaded activity or round. Download the report again.`,
        );
      }
    }
    const noun = fact.kind === 'quiz' ? 'quiz' : 'assessment';
    if (fact.kind !== target.kind) {
      throw badRequest(
        `This file includes the ${noun} “${fact.activityName}”. Import it from ${fact.kind === 'quiz' ? 'Quiz' : 'Assessment'} reports.`,
      );
    }
    if (fact.activityId !== target.activityId) {
      const where = target.kind === 'quiz' ? 'quiz' : 'assessment';
      throw badRequest(
        `This file includes attempts from “${fact.activityName}”. Choose that ${noun}, or download this ${where}’s report again.`,
      );
    }
    if (target.kind === 'quiz') {
      if (fact.roundId) throw badRequest(`Attempt ${attemptId} belongs to a round, not this quiz.`);
    } else if (!fact.roundId || !target.rounds.some((round) => round.id === fact.roundId)) {
      const label = fact.roundName ? `“${fact.roundName}”` : 'A round in this file';
      throw badRequest(`${label} is not part of “${target.activityName}”.`);
    }
  }

  const bySheet = new Map<string, Set<string>>();
  for (const mark of marks) {
    const fact = facts.get(mark.attemptId);
    if (!fact) continue;
    const key = `${fact.activityId}\n${fact.roundId ?? ''}`;
    const keys = bySheet.get(mark.sheetName) ?? new Set<string>();
    keys.add(key);
    bySheet.set(mark.sheetName, keys);
  }
  for (const [sheetName, keys] of bySheet) {
    if (keys.size <= 1) continue;
    throw badRequest(
      target.kind === 'assessment'
        ? `Sheet “${sheetName}” mixes more than one round.`
        : `Sheet “${sheetName}” mixes more than one quiz.`,
    );
  }
}

function cellText(value: CellValue): string {
  if (value == null) return '';
  if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') {
    return String(value).trim();
  }
  if (value instanceof Date) return value.toISOString();
  if (typeof value === 'object' && 'text' in value && typeof value.text === 'string') {
    return value.text.trim();
  }
  if (typeof value === 'object' && 'result' in value) {
    return cellText(value.result as CellValue);
  }
  if (typeof value === 'object' && 'richText' in value && Array.isArray(value.richText)) {
    return value.richText
      .map((part: { text?: string }) => part.text ?? '')
      .join('')
      .trim();
  }
  return '';
}

function headerMap(sheet: Worksheet): Map<string, number> {
  const map = new Map<string, number>();
  sheet.getRow(1).eachCell({ includeEmpty: false }, (cell, col) => {
    const text = cellText(cell.value);
    if (text) map.set(text, col);
  });
  return map;
}

/** Reads Qn Marks against the hidden ImportKeys sheet. Rejects a shifted or non-numeric file. */
export async function parseMarksWorkbook(buffer: Buffer): Promise<ParsedMark[]> {
  const workbook = await loadWorkbook(buffer);
  const keys = workbook.getWorksheet(IMPORT_KEYS_SHEET);
  if (!keys) {
    throw badRequest('This file is missing the ImportKeys sheet. Download the report again.');
  }
  const keyHeaders = headerMap(keys);
  const attemptCol = keyHeaders.get('Attempt ID');
  const qCol = keyHeaders.get('Q');
  const versionCol = keyHeaders.get('Question Version ID');
  const textCol = keyHeaders.get('Question Text');
  const activityCol = keyHeaders.get('Activity ID');
  const roundCol = keyHeaders.get('Round ID');
  if (!attemptCol || !qCol || !versionCol || !textCol) {
    throw badRequest('ImportKeys is missing Attempt ID, Q, Question Version ID, or Question Text.');
  }
  if ((activityCol && !roundCol) || (!activityCol && roundCol)) {
    throw badRequest('ImportKeys is missing Activity ID or Round ID.');
  }
  const identity = Boolean(activityCol && roundCol);

  const keyBy = new Map<
    string,
    { versionId: string; text: string; activityId: string | null; roundId: string | null }
  >();
  const expectedQs = new Map<string, Set<number>>();
  keys.eachRow((row, rowNumber) => {
    if (rowNumber === 1) return;
    const attemptId = cellText(row.getCell(attemptCol).value);
    const q = Number(cellText(row.getCell(qCol).value));
    const versionId = cellText(row.getCell(versionCol).value);
    const text = cellText(row.getCell(textCol).value);
    if (!attemptId || !versionId || !Number.isInteger(q) || q < 1) return;
    const activityId = identity ? cellText(row.getCell(activityCol!).value) : null;
    const roundText = identity ? cellText(row.getCell(roundCol!).value) : '';
    if (identity && !activityId) {
      throw badRequest(`ImportKeys is missing Activity ID for attempt ${attemptId}.`);
    }
    const roundId = identity && roundText ? roundText : null;
    const key = `${attemptId}\n${q}`;
    const previous = keyBy.get(key);
    if (previous && (previous.activityId !== activityId || previous.roundId !== roundId)) {
      throw badRequest(`Attempt ${attemptId} lists more than one activity or round.`);
    }
    keyBy.set(key, { versionId, text, activityId, roundId });
    const qs = expectedQs.get(attemptId) ?? new Set<number>();
    qs.add(q);
    expectedQs.set(attemptId, qs);
  });

  const marks: ParsedMark[] = [];
  const seen = new Set<string>();
  for (const sheet of workbook.worksheets) {
    if (sheet.name === IMPORT_KEYS_SHEET) continue;
    const headers = headerMap(sheet);
    const attemptColSheet = headers.get('Attempt ID');
    if (!attemptColSheet) throw badRequest(`Sheet “${sheet.name}” is missing Attempt ID.`);
    const markCols: { q: number; col: number; textCol: number | undefined }[] = [];
    for (const [header, col] of headers) {
      const match = /^Q(\d+) Marks$/.exec(header);
      if (!match?.[1]) continue;
      const q = Number(match[1]);
      markCols.push({ q, col, textCol: headers.get(`Q${q} Question Text`) });
    }

    sheet.eachRow((row, rowNumber) => {
      if (rowNumber === 1) return;
      const attemptId = cellText(row.getCell(attemptColSheet).value);
      if (!attemptId) return;
      if (seen.has(attemptId)) throw badRequest(`Attempt ${attemptId} appears more than once.`);
      seen.add(attemptId);
      const expected = expectedQs.get(attemptId);
      if (!expected || expected.size === 0) {
        throw badRequest(`Attempt ${attemptId} is not in ImportKeys.`);
      }
      for (const q of expected) {
        if (!markCols.some((col) => col.q === q)) {
          throw badRequest(`Attempt ${attemptId} is missing Q${q} Marks.`);
        }
      }
      for (const col of markCols) {
        const key = keyBy.get(`${attemptId}\n${col.q}`);
        if (!key) {
          throw badRequest(`Q${col.q} Marks on “${sheet.name}” is not in ImportKeys.`);
        }
        const sheetText = col.textCol ? cellText(row.getCell(col.textCol).value) : '';
        if (sheetText && key.text && sheetText !== key.text) {
          throw badRequest(
            `Q${col.q} on attempt ${attemptId} does not match the downloaded question. Download the report again.`,
          );
        }
        const raw = cellText(row.getCell(col.col).value);
        let awarded: number | null = null;
        if (raw !== '') {
          const value = Number(raw);
          if (!Number.isFinite(value)) {
            throw badRequest(`Q${col.q} Marks for attempt ${attemptId} must be a number.`);
          }
          awarded = value;
        }
        marks.push({
          attemptId,
          questionVersionId: key.versionId,
          awarded,
          q: col.q,
          sheetName: sheet.name,
          activityId: key.activityId,
          roundId: key.roundId,
        });
      }
    });
  }
  return marks;
}

function sameAward(previous: number | null, next: number | null): boolean {
  if (previous == null || next == null) return previous == null && next == null;
  return Math.abs(previous - next) < 1e-9;
}

export type ImportMarksTarget = {
  kind: 'quiz' | 'assessment';
  activityId: string;
};

/** Writes Qn Marks onto the submitted attempts in this organization and recomputes each result. */
export async function importReportMarks(
  organizationId: string,
  buffer: Buffer,
  target: ImportMarksTarget,
) {
  const activity = await prisma.activity.findFirst({
    where: { organizationId, id: target.activityId },
    select: {
      id: true,
      name: true,
      kind: true,
      rounds: { select: { id: true, name: true } },
    },
  });
  if (!activity) {
    throw badRequest(
      target.kind === 'quiz' ? 'Choose a quiz that exists.' : 'Choose an assessment that exists.',
    );
  }
  if (activity.kind !== target.kind) {
    throw badRequest(
      activity.kind === 'quiz'
        ? 'This is a quiz. Import it from Quiz reports.'
        : 'This is an assessment. Import it from Assessment reports.',
    );
  }

  const marks = await parseMarksWorkbook(buffer);
  const byAttempt = new Map<string, ParsedMark[]>();
  for (const mark of marks) {
    const list = byAttempt.get(mark.attemptId) ?? [];
    list.push(mark);
    byAttempt.set(mark.attemptId, list);
  }
  if (byAttempt.size === 0) return { updated: 0, unchanged: 0 };

  const attempts = await prisma.attempt.findMany({
    where: { organizationId, id: { in: [...byAttempt.keys()] } },
    include: { responses: true, result: true, activity: true, round: true },
  });
  const found = new Map(attempts.map((attempt) => [attempt.id, attempt]));
  for (const id of byAttempt.keys()) {
    const attempt = found.get(id);
    if (!attempt) throw badRequest(`Attempt ${id} was not found.`);
    if (attempt.status !== 'submitted' && attempt.status !== 'auto_submitted') {
      throw badRequest(`Attempt ${id} is not a submitted attempt.`);
    }
    if (!attempt.result) throw badRequest(`Attempt ${id} has no result to update.`);
  }

  assertMarksMatchTarget(
    marks,
    {
      kind: target.kind,
      activityId: activity.id,
      activityName: activity.name,
      rounds: activity.rounds,
    },
    attempts.map((attempt) => ({
      id: attempt.id,
      activityId: attempt.activityId,
      activityName: attempt.activity.name,
      kind: attempt.activity.kind,
      roundId: attempt.roundId,
      roundName: attempt.round?.name ?? null,
    })),
  );

  const versionIds = [
    ...new Set(attempts.flatMap((attempt) => attempt.responses.map((r) => r.questionVersionId))),
  ];
  const versions = await prisma.questionVersion.findMany({
    where: { organizationId, id: { in: versionIds } },
  });
  const versionById = new Map(versions.map((version) => [version.id, version]));

  let updated = 0;
  let unchanged = 0;

  await prisma.$transaction(async (tx) => {
    for (const [attemptId, rows] of byAttempt) {
      const attempt = found.get(attemptId)!;
      const behaviour =
        attempt.activity.kind === 'quiz'
          ? parseQuizSettings(attempt.activity.settings)
          : attempt.round
            ? parseRoundRow(attempt.round)
            : null;
      const negativeEnabled = Boolean(behaviour?.negativeMarkingEnabled);
      const penalty =
        negativeEnabled && behaviour && behaviour.negativeMarkPoints > 0
          ? behaviour.negativeMarkPoints
          : 0;
      const min = penalty > 0 ? -penalty : 0;
      const paper = new Set([
        ...attempt.questionOrder,
        ...attempt.responses.map((response) => response.questionVersionId),
      ]);
      const award = new Map<string, number | null>(
        attempt.responses.map((response) => [
          response.questionVersionId,
          response.awardedPoints == null ? null : toNumber(response.awardedPoints),
        ]),
      );
      let changed = false;
      for (const row of rows) {
        const version = versionById.get(row.questionVersionId);
        if (!version) throw badRequest(`Question for Q${row.q} was not found.`);
        if (!paper.has(version.id)) {
          throw badRequest(`Q${row.q} is not on attempt ${attemptId}.`);
        }
        const points = toNumber(version.points);
        if (row.awarded != null && (row.awarded > points + 1e-9 || row.awarded < min - 1e-9)) {
          throw badRequest(`Q${row.q} Marks must be between ${min} and ${points}.`);
        }
        const response = attempt.responses.find((item) => item.questionVersionId === version.id);
        if (!response) throw badRequest(`Q${row.q} has no saved answer on this attempt.`);
        const previous = award.get(version.id) ?? null;
        if (sameAward(previous, row.awarded)) continue;
        changed = true;
        award.set(version.id, row.awarded);
        await tx.attemptResponse.update({
          where: { id: response.id },
          data: { awardedPoints: row.awarded },
        });
      }
      if (!changed) {
        unchanged += 1;
        continue;
      }

      const tallied = tallyAttemptScore(
        attempt.responses.flatMap((response) => {
          const version = versionById.get(response.questionVersionId);
          if (!version) return [];
          const points = toNumber(version.points);
          return [
            {
              points,
              earned: scoreObjective(version.type, version.answerKey, response.answer, points),
              awarded: award.get(response.questionVersionId) ?? null,
              answered: hasSubmittedAnswer(version.type, response.answer),
            },
          ];
        }),
        { enabled: negativeEnabled, penalty },
      );
      const percent = tallied.maxScore > 0 ? (tallied.score / tallied.maxScore) * 100 : 0;
      const roundSettings = attempt.round ? parseRoundRow(attempt.round) : null;
      const passed = roundSettings
        ? meetsPassRule(roundSettings, tallied.score, percent)
        : attempt.activity.passingPercent == null
          ? null
          : percent >= toNumber(attempt.activity.passingPercent);
      const result = attempt.result!;
      await tx.result.update({
        where: { id: result.id },
        data: {
          score: tallied.score,
          maxScore: tallied.maxScore,
          percent,
          passed,
        },
      });
      await tx.resultRevision.create({
        data: {
          organizationId,
          resultId: result.id,
          score: tallied.score,
          maxScore: tallied.maxScore,
          percent,
          reason: 'manual_import',
        },
      });
      updated += 1;
    }
  });

  return { updated, unchanged };
}
