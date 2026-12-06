import { createHash } from 'node:crypto';
import { env } from '../../config/env.js';

const DEV_KEY = Buffer.alloc(32, 7);

export function encryptionKey(): Buffer {
  const raw = env.SETTINGS_ENCRYPTION_KEY?.trim();
  if (!raw) {
    if (env.NODE_ENV === 'production') {
      throw new Error('SETTINGS_ENCRYPTION_KEY is required in production.');
    }
    return DEV_KEY;
  }
  const key = Buffer.from(raw, 'base64');
  if (key.length !== 32) {
    throw new Error('SETTINGS_ENCRYPTION_KEY must be 32 bytes of base64.');
  }
  return key;
}

export function emailTransport(): 'log' | 'live' {
  if (env.EMAIL_TRANSPORT) return env.EMAIL_TRANSPORT;
  return env.NODE_ENV === 'production' ? 'live' : 'log';
}

export function oauthRedirectUri(): string {
  return `${env.API_PUBLIC_URL.replace(/\/$/, '')}/api/settings/email-accounts/oauth/callback`;
}

export function adminEmailAccountsUrl(query: Record<string, string>): string {
  const url = new URL('/settings/email-accounts', env.ADMIN_APP_URL.replace(/\/$/, '') + '/');
  for (const [key, value] of Object.entries(query)) url.searchParams.set(key, value);
  return url.toString();
}

export function participantLoginUrl(): string {
  return new URL('/login', env.PARTICIPANT_APP_URL.replace(/\/$/, '') + '/').toString();
}

export function participantQuizUrl(): string {
  return new URL('/quizzes', env.PARTICIPANT_APP_URL.replace(/\/$/, '') + '/').toString();
}

export function hashState(state: string): string {
  return createHash('sha256').update(state).digest('hex');
}

/** Keep a provider error an admin can read. Never return tokens or codes. */
export function plainProviderError(status: number, body: string): string {
  let message = '';
  try {
    const parsed = JSON.parse(body) as {
      error?: string | { code?: string; message?: string };
      error_description?: string;
      message?: string;
      data?: { moreInfo?: string };
    };
    if (typeof parsed.error === 'string') message = parsed.error;
    else if (parsed.error?.message) message = parsed.error.message;
    else if (parsed.error?.code) message = parsed.error.code;
    if (parsed.error_description) message = parsed.error_description;
    if (!message && parsed.message) message = parsed.message;
    if (!message && parsed.data?.moreInfo) message = parsed.data.moreInfo;
  } catch {
    message = body.replace(/\s+/g, ' ').trim();
  }
  const cleaned = message.replace(/[A-Za-z0-9_-]{40,}/g, '…').slice(0, 240);
  if (cleaned) return cleaned;
  return `The mail provider returned ${status}.`;
}

export function maskAddress(address: string): string {
  const [local, domain] = address.split('@');
  if (!local || !domain) return 'hidden';
  return `${local.slice(0, 1)}***@${domain}`;
}
