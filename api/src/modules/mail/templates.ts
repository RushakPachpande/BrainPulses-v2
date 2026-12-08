import { prisma } from '../../lib/prisma.js';
import { writeAudit } from '../../lib/audit.js';
import { recordStaffAudit, staffSnapshot } from '../../lib/staff-audit.js';
import { badRequest, notFound } from '../../lib/errors.js';
import { extractPlaceholders } from './placeholders.js';
import { sanitizeEmailHtml } from './html.js';

const MAX_HTML = 200_000;
const MAX_NAME = 120;

export type EmailTemplateRow = {
  id: string;
  name: string;
  html: string;
  variables: string[];
  createdAt: string;
  updatedAt: string;
};

function mapRow(row: {
  id: string;
  name: string;
  html: string;
  createdAt: Date;
  updatedAt: Date;
}): EmailTemplateRow {
  return {
    id: row.id,
    name: row.name,
    html: row.html,
    variables: extractPlaceholders(row.html),
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

function cleanName(name: string): string {
  const trimmed = name.trim();
  if (!trimmed) throw badRequest('Enter a template name.', { name: 'Enter a template name.' });
  if (trimmed.length > MAX_NAME)
    throw badRequest('Name is too long.', { name: 'Name is too long.' });
  return trimmed;
}

function cleanHtml(html: string): string {
  if (!html.trim())
    throw badRequest('Upload or paste HTML for this template.', { html: 'HTML is required.' });
  if (html.length > MAX_HTML) {
    throw badRequest('HTML is too large (max 200 KB).', { html: 'HTML is too large.' });
  }
  const clean = sanitizeEmailHtml(html);
  if (!clean.trim())
    throw badRequest('That HTML had nothing we could keep.', { html: 'Invalid HTML.' });
  return clean;
}

export async function listTemplates(organizationId: string): Promise<EmailTemplateRow[]> {
  const rows = await prisma.emailTemplate.findMany({
    where: { organizationId },
    orderBy: { updatedAt: 'desc' },
  });
  return rows.map(mapRow);
}

export async function getTemplate(organizationId: string, id: string): Promise<EmailTemplateRow> {
  const row = await prisma.emailTemplate.findFirst({ where: { organizationId, id } });
  if (!row) throw notFound('Template not found.');
  return mapRow(row);
}

export async function createTemplate(
  organizationId: string,
  userId: string,
  input: { name: string; html: string },
): Promise<EmailTemplateRow> {
  const row = await prisma.emailTemplate.create({
    data: {
      organizationId,
      name: cleanName(input.name),
      html: cleanHtml(input.html),
    },
  });
  await writeAudit({
    organizationId,
    actorType: 'user',
    actorUserId: userId,
    action: 'email_template.create',
    targetType: 'email_template',
    targetId: row.id,
  });
  await recordStaffAudit({
    organizationId,
    actorUserId: userId,
    action: 'email_template.create',
    targetType: 'email_template',
    targetId: row.id,
    summary: `Created email template “${row.name}”.`,
    ...staffSnapshot({
      table: 'email_templates',
      op: 'create',
      id: row.id,
      before: null,
      after: row,
      keys: ['id', 'organizationId', 'name', 'html', 'createdAt', 'updatedAt'],
    }),
  });
  return mapRow(row);
}

export async function updateTemplate(
  organizationId: string,
  userId: string,
  id: string,
  input: { name?: string; html?: string },
): Promise<EmailTemplateRow> {
  const existing = await prisma.emailTemplate.findFirst({ where: { organizationId, id } });
  if (!existing) throw notFound('Template not found.');
  const row = await prisma.emailTemplate.update({
    where: { id },
    data: {
      ...(input.name !== undefined ? { name: cleanName(input.name) } : {}),
      ...(input.html !== undefined ? { html: cleanHtml(input.html) } : {}),
    },
  });
  await writeAudit({
    organizationId,
    actorType: 'user',
    actorUserId: userId,
    action: 'email_template.update',
    targetType: 'email_template',
    targetId: row.id,
  });
  await recordStaffAudit({
    organizationId,
    actorUserId: userId,
    action: 'email_template.update',
    targetType: 'email_template',
    targetId: row.id,
    summary: `Updated email template “${row.name}”.`,
    ...staffSnapshot({
      table: 'email_templates',
      op: 'update',
      id: row.id,
      before: existing,
      after: row,
      keys: ['id', 'organizationId', 'name', 'html', 'createdAt', 'updatedAt'],
    }),
  });
  return mapRow(row);
}

export async function deleteTemplate(
  organizationId: string,
  userId: string,
  id: string,
): Promise<{ deleted: true }> {
  const existing = await prisma.emailTemplate.findFirst({ where: { organizationId, id } });
  if (!existing) throw notFound('Template not found.');
  await prisma.emailTemplate.delete({ where: { id } });
  await writeAudit({
    organizationId,
    actorType: 'user',
    actorUserId: userId,
    action: 'email_template.delete',
    targetType: 'email_template',
    targetId: id,
  });
  await recordStaffAudit({
    organizationId,
    actorUserId: userId,
    action: 'email_template.delete',
    targetType: 'email_template',
    targetId: id,
    summary: `Deleted email template “${existing.name}”.`,
    ...staffSnapshot({
      table: 'email_templates',
      op: 'delete',
      id,
      before: existing,
      after: null,
      keys: ['id', 'organizationId', 'name', 'html', 'createdAt', 'updatedAt'],
    }),
  });
  return { deleted: true };
}
