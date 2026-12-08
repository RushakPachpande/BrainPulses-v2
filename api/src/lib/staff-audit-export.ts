import { stringify } from 'csv-stringify/sync';
import { sanitizeCsvCell } from './csv.js';
import { createWorkbook } from './excel-workbook.js';
import { EXPORT_CAP, displayValue } from './staff-audit-core.js';

export type ExportRow = {
  createdAt: string;
  actorName: string;
  actorEmail: string;
  actorRole: string;
  action: string;
  targetType: string;
  targetId: string;
  summary: string;
  reversible: string;
  reason: string;
  changes: string;
};

const COLUMNS: { key: keyof ExportRow; label: string }[] = [
  { key: 'createdAt', label: 'When' },
  { key: 'actorName', label: 'User' },
  { key: 'actorEmail', label: 'Email' },
  { key: 'actorRole', label: 'Role' },
  { key: 'action', label: 'Action' },
  { key: 'targetType', label: 'Target type' },
  { key: 'targetId', label: 'Target id' },
  { key: 'summary', label: 'Summary' },
  { key: 'reversible', label: 'Reversible' },
  { key: 'reason', label: 'Reason' },
  { key: 'changes', label: 'Changes' },
];

export function exportNotice(capped: boolean) {
  return capped ? `Export limited to the first ${EXPORT_CAP} matching rows.` : null;
}

export function toExportRows(
  rows: {
    createdAt: Date;
    actorName: string;
    actorEmail: string;
    actorRole: string;
    action: string;
    targetType: string;
    targetId: string | null;
    summary: string;
    reversible: boolean;
    reason: string | null;
    changes: unknown;
  }[],
): ExportRow[] {
  return rows.map((row) => ({
    createdAt: row.createdAt.toISOString(),
    actorName: row.actorName,
    actorEmail: row.actorEmail,
    actorRole: row.actorRole,
    action: row.action,
    targetType: row.targetType,
    targetId: row.targetId ?? '',
    summary: row.summary,
    reversible: row.reversible ? 'yes' : 'no',
    reason: row.reason ?? '',
    changes: displayValue(row.changes),
  }));
}

function safeCell(value: string) {
  return sanitizeCsvCell(value);
}

function safeRow(row: ExportRow): ExportRow {
  return {
    createdAt: safeCell(row.createdAt),
    actorName: safeCell(row.actorName),
    actorEmail: safeCell(row.actorEmail),
    actorRole: safeCell(row.actorRole),
    action: safeCell(row.action),
    targetType: safeCell(row.targetType),
    targetId: safeCell(row.targetId),
    summary: safeCell(row.summary),
    reversible: safeCell(row.reversible),
    reason: safeCell(row.reason),
    changes: safeCell(row.changes),
  };
}

export function toCsv(rows: ExportRow[], notice: string | null) {
  const body = rows.map(safeRow);
  const csv = stringify(body, { header: true, columns: COLUMNS.map((column) => column.key) });
  return notice ? `"${notice.replaceAll('"', '""')}"\n${csv}` : csv;
}

export function toJson(rows: ExportRow[], notice: string | null, total: number) {
  return JSON.stringify(
    {
      notice,
      capped: Boolean(notice),
      total,
      exported: rows.length,
      rows: rows.map(safeRow),
    },
    null,
    2,
  );
}

function xmlEscape(value: string) {
  return safeCell(value)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
}

export function toXml(rows: ExportRow[], notice: string | null) {
  const items = rows
    .map((row) => {
      const fields = COLUMNS.map(
        (column) => `    <${column.key}>${xmlEscape(row[column.key])}</${column.key}>`,
      ).join('\n');
      return `  <event>\n${fields}\n  </event>`;
    })
    .join('\n');
  const note = notice ? `  <notice>${xmlEscape(notice)}</notice>\n` : '';
  return `<?xml version="1.0" encoding="UTF-8"?>\n<auditLog>\n${note}${items}\n</auditLog>\n`;
}

function htmlEscape(value: string) {
  return xmlEscape(value);
}

export function toHtml(rows: ExportRow[], notice: string | null) {
  const head = COLUMNS.map((column) => `<th>${htmlEscape(column.label)}</th>`).join('');
  const body = rows
    .map((row) => {
      const cells = COLUMNS.map((column) => `<td>${htmlEscape(row[column.key])}</td>`).join('');
      return `<tr>${cells}</tr>`;
    })
    .join('');
  const note = notice ? `<p>${htmlEscape(notice)}</p>` : '';
  return `<!DOCTYPE html><html><head><meta charset="utf-8"><title>Audit log</title></head><body>${note}<table><thead><tr>${head}</tr></thead><tbody>${body}</tbody></table></body></html>`;
}

export function toMarkdown(rows: ExportRow[], notice: string | null) {
  const header = `| ${COLUMNS.map((column) => column.label).join(' | ')} |`;
  const rule = `| ${COLUMNS.map(() => '---').join(' | ')} |`;
  const body = rows
    .map((row) => {
      const cells = COLUMNS.map((column) =>
        safeCell(row[column.key]).replaceAll('|', '\\|').replaceAll('\n', ' '),
      );
      return `| ${cells.join(' | ')} |`;
    })
    .join('\n');
  const note = notice ? `${notice}\n\n` : '';
  return `${note}${header}\n${rule}\n${body}\n`;
}

export async function toExcel(rows: ExportRow[], notice: string | null) {
  const workbook = await createWorkbook();
  const sheet = workbook.addWorksheet('Audit log');
  sheet.addRow(COLUMNS.map((column) => column.label));
  if (notice) sheet.addRow([notice]);
  for (const row of rows) {
    const safe = safeRow(row);
    sheet.addRow(COLUMNS.map((column) => safe[column.key]));
  }
  const buffer = await workbook.xlsx.writeBuffer();
  return Buffer.from(buffer);
}

export async function toPdf(rows: ExportRow[], notice: string | null) {
  const { default: PDFDocument } = await import('pdfkit');
  const doc = new PDFDocument({ margin: 40, size: 'A4' });
  const chunks: Buffer[] = [];
  const done = new Promise<Buffer>((resolve, reject) => {
    doc.on('data', (chunk: Buffer) => chunks.push(chunk));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);
  });
  doc.fontSize(16).text('Staff audit log');
  if (notice) doc.moveDown(0.5).fontSize(10).text(notice);
  doc.moveDown();
  doc.fontSize(9);
  for (const row of rows) {
    const safe = safeRow(row);
    doc.text(
      `${safe.createdAt}  ${safe.actorName} <${safe.actorEmail}>  ${safe.action}  ${safe.summary}`,
    );
    if (safe.changes) doc.text(`Changes: ${safe.changes}`);
    if (safe.reason) doc.text(`Reason: ${safe.reason}`);
    doc.moveDown(0.4);
  }
  doc.end();
  return done;
}
