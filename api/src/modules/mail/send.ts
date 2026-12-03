import type { EmailProvider, ZohoDataCenter } from '#prisma';
import { emailImageFileIds, sanitizeEmailHtml } from './html.js';
import { plainProviderError } from './config.js';
import { RetryableMailError } from './oauth.js';
import { zohoMailHost } from './oauth.js';

export type OutboundImage = {
  fileId: string;
  filename: string;
  mimeType: string;
  bytes: Buffer;
};

export type OutboundMessage = {
  fromName: string;
  fromAddress: string;
  to: string;
  subject: string;
  html: string;
  text: string;
  images: OutboundImage[];
};

export type SendResult =
  | { status: 'sent' }
  | { status: 'skipped'; reason: string }
  | { status: 'failed'; reason: string; retry?: boolean; reconnect?: boolean };

function cidFor(fileId: string): string {
  return `img-${fileId}`;
}

export function htmlWithCid(html: string): string {
  return sanitizeEmailHtml(html).replace(
    /<img data-file-id="([^"]+)" alt="([^"]*)">/g,
    (_match, fileId: string, alt: string) => `<img src="cid:${cidFor(fileId)}" alt="${alt}">`,
  );
}

function htmlWithData(html: string, images: OutboundImage[]): string {
  const byId = new Map(images.map((image) => [image.fileId, image]));
  return sanitizeEmailHtml(html).replace(
    /<img data-file-id="([^"]+)" alt="([^"]*)">/g,
    (match, fileId: string, alt: string) => {
      const image = byId.get(fileId);
      if (!image) return match;
      const b64 = image.bytes.toString('base64');
      return `<img src="data:${image.mimeType};base64,${b64}" alt="${alt}">`;
    },
  );
}

function encodeMime(message: OutboundMessage): string {
  const html = htmlWithCid(message.html);
  const boundary = `bp_${Date.now().toString(36)}`;
  const related = `rel_${Date.now().toString(36)}`;
  const lines = [
    `From: ${quoteName(message.fromName)} <${message.fromAddress}>`,
    `To: ${message.to}`,
    `Subject: ${encodeSubject(message.subject)}`,
    'MIME-Version: 1.0',
    `Content-Type: multipart/mixed; boundary="${boundary}"`,
    '',
    `--${boundary}`,
    `Content-Type: multipart/related; boundary="${related}"`,
    '',
    `--${related}`,
    'Content-Type: text/plain; charset="UTF-8"',
    'Content-Transfer-Encoding: 8bit',
    '',
    message.text,
    '',
    `--${related}`,
    'Content-Type: text/html; charset="UTF-8"',
    'Content-Transfer-Encoding: 8bit',
    '',
    html,
    '',
  ];
  for (const image of message.images) {
    lines.push(
      `--${related}`,
      `Content-Type: ${image.mimeType}`,
      'Content-Transfer-Encoding: base64',
      `Content-ID: <${cidFor(image.fileId)}>`,
      'Content-Disposition: inline',
      '',
      image.bytes.toString('base64'),
      '',
    );
  }
  lines.push(`--${related}--`, `--${boundary}--`, '');
  return lines.join('\r\n');
}

function quoteName(name: string): string {
  return `"${name.replaceAll('"', '')}"`;
}

function encodeSubject(subject: string): string {
  if (/^[\x20-\x7E]*$/.test(subject)) return subject;
  return `=?UTF-8?B?${Buffer.from(subject, 'utf8').toString('base64')}?=`;
}

async function providerFetch(
  url: string,
  init: RequestInit,
): Promise<{ status: number; body: string }> {
  try {
    const response = await fetch(url, init);
    const body = await response.text();
    return { status: response.status, body };
  } catch (err) {
    throw new RetryableMailError(
      err instanceof Error ? err.message : 'The mail provider did not respond.',
    );
  }
}

function classify(status: number, body: string): SendResult {
  const reason = plainProviderError(status, body);
  if (status === 429 || status >= 500) return { status: 'failed', reason, retry: true };
  if (status === 401 || status === 403) return { status: 'failed', reason, reconnect: true };
  return { status: 'failed', reason };
}

export async function sendWithProvider(input: {
  provider: EmailProvider;
  accessToken: string;
  zohoDataCenter: ZohoDataCenter | null;
  zohoAccountId: string | null;
  message: OutboundMessage;
}): Promise<SendResult> {
  if (input.provider === 'microsoft') return sendMicrosoft(input.accessToken, input.message);
  if (input.provider === 'google') return sendGmail(input.accessToken, input.message);
  return sendZoho(input.accessToken, input.zohoDataCenter, input.zohoAccountId, input.message);
}

async function sendMicrosoft(accessToken: string, message: OutboundMessage): Promise<SendResult> {
  const html = htmlWithCid(message.html);
  const attachments = message.images.map((image) => ({
    '@odata.type': '#microsoft.graph.fileAttachment',
    name: image.filename,
    contentType: image.mimeType,
    contentBytes: image.bytes.toString('base64'),
    isInline: true,
    contentId: cidFor(image.fileId),
  }));
  const result = await providerFetch('https://graph.microsoft.com/v1.0/me/sendMail', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      message: {
        subject: message.subject,
        body: { contentType: 'HTML', content: html },
        toRecipients: [{ emailAddress: { address: message.to } }],
        from: { emailAddress: { address: message.fromAddress, name: message.fromName } },
        attachments,
      },
      saveToSentItems: true,
    }),
  });
  if (result.status === 202 || result.status === 200) return { status: 'sent' };
  return classify(result.status, result.body);
}

async function sendGmail(accessToken: string, message: OutboundMessage): Promise<SendResult> {
  const raw = Buffer.from(encodeMime(message), 'utf8').toString('base64url');
  const result = await providerFetch(
    'https://gmail.googleapis.com/gmail/v1/users/me/messages/send',
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ raw }),
    },
  );
  if (result.status === 200) return { status: 'sent' };
  return classify(result.status, result.body);
}

async function sendZoho(
  accessToken: string,
  dc: ZohoDataCenter | null,
  accountId: string | null,
  message: OutboundMessage,
): Promise<SendResult> {
  if (!accountId)
    return { status: 'failed', reason: 'Reconnect this Zoho account.', reconnect: true };
  const html = htmlWithData(message.html, message.images);
  const result = await providerFetch(
    `${zohoMailHost(dc ?? 'com')}/api/accounts/${encodeURIComponent(accountId)}/messages`,
    {
      method: 'POST',
      headers: {
        Authorization: `Zoho-oauthtoken ${accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        fromAddress: message.fromAddress,
        toAddress: message.to,
        subject: message.subject,
        content: html,
        mailFormat: 'html',
      }),
    },
  );
  if (result.status === 200) return { status: 'sent' };
  return classify(result.status, result.body);
}

export async function mailboxAddress(input: {
  provider: EmailProvider;
  accessToken: string;
  zohoDataCenter: ZohoDataCenter | null;
}): Promise<{ address: string; zohoAccountId: string | null }> {
  if (input.provider === 'microsoft') {
    const result = await providerFetch(
      'https://graph.microsoft.com/v1.0/me?$select=mail,userPrincipalName',
      { headers: { Authorization: `Bearer ${input.accessToken}` } },
    );
    if (result.status !== 200) {
      throw new Error(plainProviderError(result.status, result.body));
    }
    const body = JSON.parse(result.body) as { mail?: string | null; userPrincipalName?: string };
    const address = body.mail || body.userPrincipalName;
    if (!address) throw new Error('Microsoft did not return a mailbox address.');
    return { address, zohoAccountId: null };
  }
  if (input.provider === 'google') {
    const result = await providerFetch('https://www.googleapis.com/oauth2/v2/userinfo', {
      headers: { Authorization: `Bearer ${input.accessToken}` },
    });
    if (result.status !== 200) throw new Error(plainProviderError(result.status, result.body));
    const body = JSON.parse(result.body) as { email?: string };
    if (!body.email) throw new Error('Google did not return a mailbox address.');
    return { address: body.email, zohoAccountId: null };
  }
  const result = await providerFetch(
    `${zohoMailHost(input.zohoDataCenter ?? 'com')}/api/accounts`,
    {
      headers: { Authorization: `Zoho-oauthtoken ${input.accessToken}` },
    },
  );
  if (result.status !== 200) throw new Error(plainProviderError(result.status, result.body));
  const body = JSON.parse(result.body) as {
    data?: Array<{ accountId?: string; primaryEmailAddress?: string; mailboxAddress?: string }>;
  };
  const first = body.data?.[0];
  const address = first?.primaryEmailAddress || first?.mailboxAddress;
  if (!first?.accountId || !address) throw new Error('Zoho did not return a mailbox.');
  return { address, zohoAccountId: first.accountId };
}

export function imageIdsIn(html: string): string[] {
  return emailImageFileIds(html);
}
