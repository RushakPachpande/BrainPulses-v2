import type { EmailLogStatus } from '#prisma';
import { Prisma } from '#prisma';
import { env } from '../../config/env.js';
import { prisma } from '../../lib/prisma.js';
import { badRequest, notFound } from '../../lib/errors.js';
import { enqueueJob } from '../../lib/queue/queues.js';
import { readInlineImage } from '../files/service.js';
import {
  formActivityIds,
  normalizeFields,
  normalizeRules,
  resolveAssignment,
  type AnswerValue,
  type AssignmentRule,
  type FormField,
} from '../contest-forms/rules.js';
import { deliverMessage } from './accounts.js';
import { participantLoginUrl, participantQuizUrl } from './config.js';
import { emailHtmlText, sanitizeEmailHtml } from './html.js';
import {
  activityNameLists,
  applyImagePlaceholders,
  fillPlaceholders,
  formContactValues,
  imageTokensFor,
  SAMPLE_PLACEHOLDERS,
  type EmailImageTokens,
  type PlaceholderValues,
} from './placeholders.js';
import { RetryableMailError } from './oauth.js';
import { imageIdsIn, type OutboundImage } from './send.js';

export type EmailStatus = 'queued' | 'skipped_no_address' | 'skipped_disabled';

type Template = {
  subject: string;
  body: string;
  accountId: string | null;
  ruleId: string | null;
};

export function chooseTemplate(input: {
  emailEnabled: boolean;
  emailSubject: string | null;
  emailBody: string | null;
  emailAccountId: string | null;
  rules: AssignmentRule[];
  matchedRuleIds: string[];
}): Template | 'disabled' {
  const formSubject = input.emailSubject?.trim() ?? '';
  const formBody = input.emailBody?.trim() ?? '';
  for (const ruleId of input.matchedRuleIds) {
    const rule = input.rules.find((item) => item.id === ruleId);
    const email = rule?.email;
    if (!email?.enabled) continue;
    const subject = email.subject?.trim() || formSubject;
    const body = email.body?.trim() || formBody;
    if (!subject && !body) continue;
    return {
      subject: subject || 'Your registration',
      body: body || '<p>Your Registration ID is {registration_id}.</p>',
      accountId: email.accountId || input.emailAccountId,
      ruleId,
    };
  }
  if (!input.emailEnabled) return 'disabled';
  return {
    subject: formSubject || 'Your registration',
    body: formBody || '<p>Your Registration ID is {registration_id}.</p>',
    accountId: input.emailAccountId,
    ruleId: input.matchedRuleIds[0] ?? null,
  };
}

export function renderEmail(
  template: { subject: string; body: string },
  values: PlaceholderValues,
  images: Partial<EmailImageTokens> = {},
): { subject: string; html: string; text: string } {
  const subject = fillPlaceholders(template.subject, values, false).slice(0, 160);
  const withImages = applyImagePlaceholders(sanitizeEmailHtml(template.body), images);
  const html = fillPlaceholders(withImages, values, true);
  return { subject, html, text: emailHtmlText(html) || subject };
}

async function loadImages(organizationId: string, html: string): Promise<OutboundImage[]> {
  const images: OutboundImage[] = [];
  for (const fileId of imageIdsIn(html)) {
    try {
      const { file, buffer } = await readInlineImage(organizationId, fileId);
      images.push({
        fileId,
        filename: file.originalName || 'image',
        mimeType: file.mimeType,
        bytes: buffer,
      });
    } catch {
      // A missing logo does not stop the email.
    }
  }
  return images;
}

async function resolveAccountId(
  organizationId: string,
  preferred: string | null,
): Promise<string | null> {
  if (preferred) {
    const chosen = await prisma.emailAccount.findFirst({
      where: { organizationId, id: preferred, enabled: true },
      select: { id: true },
    });
    if (chosen) return chosen.id;
  }
  const fallback = await prisma.emailAccount.findFirst({
    where: { organizationId, isDefault: true, enabled: true },
    select: { id: true },
  });
  return fallback?.id ?? null;
}

export async function queueRegistrationEmail(input: {
  organizationId: string;
  formId: string;
  submissionId: string;
  email: string;
  matchedRuleIds: string[];
}): Promise<EmailStatus> {
  if (!input.email.trim()) return 'skipped_no_address';
  const form = await prisma.contestRegistrationForm.findFirst({
    where: { organizationId: input.organizationId, id: input.formId },
    select: {
      emailEnabled: true,
      emailSubject: true,
      emailBody: true,
      emailAccountId: true,
      rules: true,
    },
  });
  if (!form) return 'skipped_disabled';
  const chosen = chooseTemplate({
    ...form,
    rules: normalizeRules(form.rules),
    matchedRuleIds: input.matchedRuleIds,
  });
  if (chosen === 'disabled') return 'skipped_disabled';
  const accountId = await resolveAccountId(input.organizationId, chosen.accountId);
  try {
    await prisma.contestEmailLog.create({
      data: {
        organizationId: input.organizationId,
        formId: input.formId,
        submissionId: input.submissionId,
        ruleId: chosen.ruleId,
        accountId,
        kind: 'registration',
        status: 'pending',
      },
    });
  } catch (err) {
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
      return 'queued';
    }
    throw err;
  }
  const log = await prisma.contestEmailLog.findFirst({
    where: {
      organizationId: input.organizationId,
      submissionId: input.submissionId,
      kind: 'registration',
    },
    orderBy: { createdAt: 'desc' },
    select: { id: true, status: true },
  });
  if (!log || log.status === 'sent') return 'queued';
  await enqueueMailLog(log.id, input.organizationId);
  return 'queued';
}

/** BullMQ: lower number runs first. Default bulk jobs use 10; mail stays ahead. */
export const MAIL_JOB_PRIORITY = 1;

export const PENDING_REQUEUE_BATCH = 50;

async function enqueueMailLog(
  logId: string,
  organizationId: string,
): Promise<'queued' | 'deferred'> {
  try {
    await enqueueJob(
      'mail.registration',
      { type: 'mail.registration', organizationId, logId },
      { jobId: `mail-${logId}`, priority: MAIL_JOB_PRIORITY },
    );
    await prisma.contestEmailLog.updateMany({
      where: { id: logId, organizationId, status: 'pending' },
      data: { status: 'queued' },
    });
    return 'queued';
  } catch {
    await prisma.contestEmailLog.updateMany({
      where: { id: logId, organizationId, status: { in: ['pending', 'queued'] } },
      data: { status: 'pending', reason: 'Waiting to send.' },
    });
    return 'deferred';
  }
}

/** Drain pending registration mail into BullMQ. Stops when a batch is empty or enqueue defers. */
export async function requeuePending(organizationId?: string): Promise<{ enqueued: number }> {
  let enqueued = 0;
  for (;;) {
    const rows = await prisma.contestEmailLog.findMany({
      where: {
        status: 'pending',
        ...(organizationId ? { organizationId } : {}),
      },
      select: { id: true, organizationId: true },
      orderBy: { createdAt: 'asc' },
      take: PENDING_REQUEUE_BATCH,
    });
    if (rows.length === 0) return { enqueued };
    for (const row of rows) {
      const result = await enqueueMailLog(row.id, row.organizationId);
      if (result === 'deferred') return { enqueued };
      enqueued += 1;
    }
    if (rows.length < PENDING_REQUEUE_BATCH) return { enqueued };
  }
}

/** Mark an in-flight mail log failed so the people list does not stay Queued forever. */
export async function markMailLogFailed(
  logId: string,
  organizationId: string,
  reason: string,
): Promise<void> {
  await prisma.contestEmailLog.updateMany({
    where: {
      id: logId,
      organizationId,
      status: { in: ['pending', 'queued'] },
    },
    data: {
      status: 'failed',
      reason: reason.replace(/\s+/g, ' ').trim().slice(0, 500) || 'Send failed.',
    },
  });
}

type MailActivity = {
  id: string;
  name: string;
  kind: 'quiz' | 'assessment';
  imageFileId: string | null;
};

async function loadFormMailContext(organizationId: string, formId: string) {
  return prisma.contestRegistrationForm.findFirst({
    where: { id: formId, organizationId },
    select: {
      assignmentMode: true,
      rules: true,
      fallbackActivityIds: true,
      fields: true,
      contest: { select: { name: true, imageFileId: true } },
      sponsor: { select: { name: true, imageFileId: true } },
      quizzes: {
        select: {
          activityId: true,
          activity: { select: { id: true, name: true, kind: true, imageFileId: true } },
        },
      },
    },
  });
}

function listedActivities(
  row: NonNullable<Awaited<ReturnType<typeof loadFormMailContext>>>,
  activityIds: string[],
): MailActivity[] {
  const wanted = new Set(activityIds);
  return row.quizzes
    .map((quiz) => quiz.activity)
    .filter(
      (activity): activity is MailActivity =>
        wanted.has(activity.id) && (activity.kind === 'quiz' || activity.kind === 'assessment'),
    );
}

export async function deliverRegistrationEmail(logId: string, organizationId: string) {
  const log = await prisma.contestEmailLog.findFirst({
    where: { id: logId, organizationId },
    include: {
      form: true,
      submission: { include: { participant: true } },
    },
  });
  if (!log) return { status: 'skipped' as const, reason: 'Email log not found.' };
  if (log.status === 'sent') return { status: 'skipped' as const, reason: 'Already sent.' };

  const attempt = log.attempts + 1;
  const fail = async (status: EmailLogStatus, reason: string) => {
    await prisma.contestEmailLog.update({
      where: { id: log.id },
      data: { status, reason: reason.slice(0, 500), attempts: attempt },
    });
    return { status: status === 'failed' ? ('failed' as const) : ('skipped' as const), reason };
  };

  const email = log.submission.participant.email?.trim() || log.submission.email.trim();
  if (!email) return fail('skipped', 'No email address.');
  const rules = normalizeRules(log.form.rules);
  const chosen = chooseTemplate({
    emailEnabled: log.form.emailEnabled,
    emailSubject: log.form.emailSubject,
    emailBody: log.form.emailBody,
    emailAccountId: log.form.emailAccountId,
    rules,
    matchedRuleIds: log.ruleId ? [log.ruleId] : [],
  });
  if (chosen === 'disabled') return fail('skipped', 'Emails are turned off for this form.');
  const accountId = log.accountId ?? (await resolveAccountId(organizationId, chosen.accountId));
  if (!accountId) return fail('failed', 'No email account is connected.');
  const account = await prisma.emailAccount.findFirst({
    where: { organizationId, id: accountId },
  });
  if (!account || !account.enabled) return fail('skipped', 'Account disabled.');
  if (account.connectionStatus !== 'connected') {
    return fail('failed', 'Reconnect this account in Settings.');
  }

  const fields = normalizeFields(log.form.fields);
  const answers = (log.submission.answers ?? {}) as Record<string, AnswerValue>;
  const formMeta = await loadFormMailContext(organizationId, log.formId);
  const contestName = formMeta?.contest?.name || 'your contest';
  const assigned = formMeta
    ? listedActivities(
        formMeta,
        resolveAssignment({
          mode: formMeta.assignmentMode,
          defaultActivityIds:
            formMeta.assignmentMode === 'all'
              ? formMeta.quizzes.map((quiz) => quiz.activityId)
              : [],
          rules: normalizeRules(formMeta.rules),
          fallbackActivityIds: formMeta.fallbackActivityIds,
          fields,
          answers,
        }).activityIds,
      )
    : [];
  const names = activityNameLists(assigned);
  const values: PlaceholderValues = {
    ...formContactValues(fields, answers),
    registration_id: log.submission.participant.code,
    login_link: participantLoginUrl(),
    quiz_link: participantQuizUrl(),
    quiz_names: names.quiz_names,
    assessment_names: names.assessment_names,
    form_name: contestName,
    contest_name: contestName,
    sponsor_name: formMeta?.sponsor?.name || '',
  };
  const imageTokens = imageTokensFor({
    sponsorName: formMeta?.sponsor?.name || '',
    sponsorImageFileId: formMeta?.sponsor?.imageFileId ?? null,
    contestName,
    contestImageFileId: formMeta?.contest?.imageFileId ?? null,
    activities: assigned,
  });

  const rendered = renderEmail(chosen, values, imageTokens);
  const images = await loadImages(organizationId, rendered.html);
  const result = await deliverMessage(organizationId, account.id, {
    fromName: account.senderName,
    fromAddress: account.connectedAddress ?? '',
    to: email,
    subject: rendered.subject,
    html: rendered.html,
    text: rendered.text,
    images,
  });
  if (result.status === 'sent') {
    await prisma.contestEmailLog.update({
      where: { id: log.id },
      data: {
        status: 'sent',
        reason: null,
        attempts: attempt,
        sentAt: new Date(),
        accountId: account.id,
      },
    });
    return { status: 'sent' as const, reason: '' };
  }
  if (result.status === 'failed' && result.retry && attempt < env.QUEUE_JOB_ATTEMPTS) {
    await prisma.contestEmailLog.update({
      where: { id: log.id },
      data: { status: 'queued', reason: result.reason.slice(0, 500), attempts: attempt },
    });
    throw new RetryableMailError(result.reason);
  }
  return fail(result.status === 'skipped' ? 'skipped' : 'failed', result.reason);
}

export async function latestEmailBySubmission(organizationId: string, formId: string) {
  const rows = await prisma.contestEmailLog.findMany({
    where: { organizationId, formId },
    orderBy: { createdAt: 'desc' },
    select: {
      submissionId: true,
      status: true,
      reason: true,
      sentAt: true,
    },
  });
  const map = new Map<
    string,
    { status: EmailLogStatus; reason: string | null; sentAt: string | null }
  >();
  for (const row of rows) {
    if (map.has(row.submissionId)) continue;
    map.set(row.submissionId, {
      status: row.status,
      reason: row.reason,
      sentAt: row.sentAt?.toISOString() ?? null,
    });
  }
  return map;
}

export async function previewRegistrationCopy(
  organizationId: string,
  formId: string,
  input: { subject: string; body: string },
) {
  const form = await loadFormMailContext(organizationId, formId);
  if (!form) throw notFound('Registration form not found.');
  const fields = normalizeFields(form.fields);
  const sampleAnswers: Record<string, AnswerValue> = {};
  for (const field of fields) {
    if (field.deleted) continue;
    sampleAnswers[field.id] = field.label || field.key;
  }
  const contestName = form.contest?.name || SAMPLE_PLACEHOLDERS.contest_name;
  const possible = listedActivities(
    form,
    formActivityIds({
      mode: form.assignmentMode,
      defaultActivityIds:
        form.assignmentMode === 'all' ? form.quizzes.map((quiz) => quiz.activityId) : [],
      rules: normalizeRules(form.rules),
      fallbackActivityIds: form.fallbackActivityIds,
    }),
  );
  const names = activityNameLists(possible);
  return renderEmail(
    input,
    {
      ...SAMPLE_PLACEHOLDERS,
      ...formContactValues(fields, sampleAnswers),
      registration_id: SAMPLE_PLACEHOLDERS.registration_id,
      login_link: participantLoginUrl(),
      quiz_link: participantQuizUrl(),
      quiz_names: names.quiz_names,
      assessment_names: names.assessment_names,
      form_name: contestName,
      contest_name: contestName,
      sponsor_name: form.sponsor?.name || SAMPLE_PLACEHOLDERS.sponsor_name,
    },
    imageTokensFor({
      sponsorName: form.sponsor?.name || SAMPLE_PLACEHOLDERS.sponsor_name,
      sponsorImageFileId: form.sponsor?.imageFileId ?? null,
      contestName,
      contestImageFileId: form.contest?.imageFileId ?? null,
      activities: possible,
    }),
  );
}

export async function sendRegistrationTest(
  organizationId: string,
  formId: string,
  input: { subject: string; body: string; accountId: string | null; to: string },
) {
  const to = input.to.trim();
  if (!to)
    throw badRequest('Enter an email address for the test.', { to: 'Enter an email address.' });
  const accountId = await resolveAccountId(organizationId, input.accountId);
  if (!accountId) throw badRequest('Choose a connected email account first.');
  const account = await prisma.emailAccount.findFirst({ where: { organizationId, id: accountId } });
  if (!account || account.connectionStatus !== 'connected') {
    throw badRequest('Connect this account before sending a test.');
  }
  const rendered = await previewRegistrationCopy(organizationId, formId, input);
  const images = await loadImages(organizationId, rendered.html);
  const result = await deliverMessage(organizationId, account.id, {
    fromName: account.senderName,
    fromAddress: account.connectedAddress ?? '',
    to,
    subject: rendered.subject,
    html: rendered.html,
    text: rendered.text,
    images,
  });
  if (result.status !== 'sent') throw badRequest(result.reason);
  return { sent: true as const };
}

export async function sendTemplateTest(
  organizationId: string,
  input: { html: string; to: string; subject?: string; formId?: string | null },
) {
  const to = input.to.trim();
  if (!to)
    throw badRequest('Enter an email address for the test.', { to: 'Enter an email address.' });
  const html = input.html.trim();
  if (!html) throw badRequest('Add the email HTML before sending a test.');
  const accountId = await resolveAccountId(organizationId, null);
  if (!accountId) throw badRequest('Choose a connected email account first.');
  const account = await prisma.emailAccount.findFirst({ where: { organizationId, id: accountId } });
  if (!account || account.connectionStatus !== 'connected') {
    throw badRequest('Connect this account before sending a test.');
  }
  const subject = (input.subject?.trim() || 'Template test').slice(0, 160);
  const rendered = input.formId
    ? await previewRegistrationCopy(organizationId, input.formId, { subject, body: html })
    : renderEmail(
        { subject, body: html },
        {
          ...SAMPLE_PLACEHOLDERS,
          login_link: participantLoginUrl(),
          quiz_link: participantQuizUrl(),
        },
      );
  const images = await loadImages(organizationId, rendered.html);
  const result = await deliverMessage(organizationId, account.id, {
    fromName: account.senderName,
    fromAddress: account.connectedAddress ?? '',
    to,
    subject: rendered.subject,
    html: rendered.html,
    text: rendered.text,
    images,
  });
  if (result.status !== 'sent') throw badRequest(result.reason);
  return { sent: true as const };
}

export async function resendRegistrationEmail(
  organizationId: string,
  formId: string,
  submissionId: string,
) {
  const submission = await prisma.contestFormSubmission.findFirst({
    where: { organizationId, formId, id: submissionId },
    include: { form: true },
  });
  if (!submission) throw notFound('Registration not found.');
  const fields = (
    Array.isArray(submission.form.fields) ? submission.form.fields : []
  ) as FormField[];
  const answers = (submission.answers ?? {}) as Record<string, AnswerValue>;
  const rules = normalizeRules(submission.form.rules);
  const assignment = resolveAssignment({
    mode: submission.form.assignmentMode,
    defaultActivityIds: [],
    rules,
    fallbackActivityIds: submission.form.fallbackActivityIds,
    fields,
    answers,
  });
  const chosen = chooseTemplate({
    emailEnabled: submission.form.emailEnabled,
    emailSubject: submission.form.emailSubject,
    emailBody: submission.form.emailBody,
    emailAccountId: submission.form.emailAccountId,
    rules,
    matchedRuleIds: assignment.matchedRuleIds,
  });
  if (chosen === 'disabled') throw badRequest('Emails are turned off for this form.');
  const accountId = await resolveAccountId(organizationId, chosen.accountId);
  const log = await prisma.contestEmailLog.create({
    data: {
      organizationId,
      formId,
      submissionId,
      ruleId: chosen.ruleId,
      accountId,
      kind: 'resend',
      status: 'pending',
    },
  });
  await enqueueMailLog(log.id, organizationId);
  return { emailStatus: 'queued' as const };
}
