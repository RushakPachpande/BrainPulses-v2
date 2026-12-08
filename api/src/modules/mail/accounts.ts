import { randomBytes } from 'node:crypto';
import type { EmailAccount, EmailProvider, Prisma, ZohoDataCenter } from '#prisma';
import { decryptSecret, encryptSecret } from '../../lib/secret-box.js';
import { prisma, withTenant } from '../../lib/prisma.js';
import { writeAudit } from '../../lib/audit.js';
import { recordStaffAudit } from '../../lib/staff-audit.js';
import { badRequest, notFound } from '../../lib/errors.js';
import {
  adminEmailAccountsUrl,
  emailTransport,
  encryptionKey,
  hashState,
  maskAddress,
  oauthRedirectUri,
} from './config.js';
import {
  RefreshRevokedError,
  RetryableMailError,
  buildAuthorizationUrl,
  exchangeAuthorizationCode,
  refreshAccessToken,
} from './oauth.js';
import { mailboxAddress, sendWithProvider, type OutboundMessage, type SendResult } from './send.js';

const STATE_TTL_MS = 10 * 60 * 1000;

export type AccountInput = {
  name: string;
  provider: EmailProvider;
  clientId: string;
  clientSecret?: string;
  tenantId?: string | null;
  zohoDataCenter?: ZohoDataCenter | null;
  senderName?: string;
  isDefault?: boolean;
  enabled?: boolean;
};

function clean(input: AccountInput) {
  const name = input.name.trim();
  const clientId = input.clientId.trim();
  const senderName = (input.senderName?.trim() || name).slice(0, 120);
  if (!name) throw badRequest('Enter an account name.', { name: 'Enter an account name.' });
  if (!clientId) throw badRequest('Enter the client ID.', { clientId: 'Enter the client ID.' });
  if (input.provider === 'microsoft' && !input.tenantId?.trim()) {
    throw badRequest('Enter the Microsoft tenant ID.', { tenantId: 'Enter the tenant ID.' });
  }
  if (input.provider === 'zoho' && !input.zohoDataCenter) {
    throw badRequest('Choose the Zoho data center.', { zohoDataCenter: 'Choose a data center.' });
  }
  return { name, clientId, senderName };
}

function toPublic(row: EmailAccount & { _count?: { forms: number } }) {
  return {
    id: row.id,
    name: row.name,
    provider: row.provider,
    clientId: row.clientId,
    hasClientSecret: true,
    tenantId: row.tenantId,
    zohoDataCenter: row.zohoDataCenter,
    senderName: row.senderName,
    connectedAddress: row.connectedAddress,
    isDefault: row.isDefault,
    enabled: row.enabled,
    connectionStatus: row.connectionStatus,
    lastTestAt: row.lastTestAt?.toISOString() ?? null,
    lastTestError: row.lastTestError,
    usedByForms: row._count?.forms ?? 0,
  };
}

async function clearOtherDefaults(organizationId: string, keepId: string) {
  await prisma.emailAccount.updateMany({
    where: { organizationId, isDefault: true, NOT: { id: keepId } },
    data: { isDefault: false },
  });
}

export async function listAccounts(organizationId: string) {
  const rows = await prisma.emailAccount.findMany({
    where: { organizationId },
    orderBy: [{ isDefault: 'desc' }, { createdAt: 'asc' }],
    include: { _count: { select: { forms: true } } },
  });
  return rows.map(toPublic);
}

export async function createAccount(organizationId: string, userId: string, input: AccountInput) {
  const cleaned = clean(input);
  if (!input.clientSecret?.trim()) {
    throw badRequest('Enter the client secret.', { clientSecret: 'Enter the client secret.' });
  }
  const created = await prisma.emailAccount.create({
    data: {
      organizationId,
      name: cleaned.name,
      provider: input.provider,
      clientId: cleaned.clientId,
      clientSecretEncrypted: encryptSecret(input.clientSecret.trim(), encryptionKey()),
      tenantId: input.provider === 'microsoft' ? input.tenantId!.trim() : null,
      zohoDataCenter: input.provider === 'zoho' ? input.zohoDataCenter : null,
      senderName: cleaned.senderName,
      isDefault: input.isDefault === true,
      enabled: input.enabled !== false,
    },
    include: { _count: { select: { forms: true } } },
  });
  if (created.isDefault) await clearOtherDefaults(organizationId, created.id);
  await writeAudit({
    organizationId,
    actorType: 'user',
    actorUserId: userId,
    action: 'email_account.create',
    targetType: 'email_account',
    targetId: created.id,
    metadata: { name: created.name, provider: created.provider },
  });
  await recordStaffAudit({
    organizationId: organizationId,
    actorUserId: userId,
    action: 'email_account.create',
    targetType: 'email_account',
    targetId: created.id,
    summary: 'email_account.create',
  });
  return toPublic(created);
}

export async function updateAccount(
  organizationId: string,
  userId: string,
  id: string,
  input: Partial<AccountInput>,
) {
  const existing = await prisma.emailAccount.findFirst({ where: { organizationId, id } });
  if (!existing) throw notFound('Email account not found.');
  const nextProvider = input.provider ?? existing.provider;
  const merged: AccountInput = {
    name: input.name ?? existing.name,
    provider: nextProvider,
    clientId: input.clientId ?? existing.clientId,
    clientSecret: input.clientSecret,
    tenantId: input.tenantId === undefined ? existing.tenantId : input.tenantId,
    zohoDataCenter:
      input.zohoDataCenter === undefined ? existing.zohoDataCenter : input.zohoDataCenter,
    senderName: input.senderName ?? existing.senderName,
    isDefault: input.isDefault ?? existing.isDefault,
    enabled: input.enabled ?? existing.enabled,
  };
  const cleaned = clean(merged);
  const credentialsChanged =
    cleaned.clientId !== existing.clientId ||
    Boolean(input.clientSecret?.trim()) ||
    nextProvider !== existing.provider ||
    (merged.tenantId ?? null) !== existing.tenantId ||
    (merged.zohoDataCenter ?? null) !== existing.zohoDataCenter;
  const updated = await prisma.emailAccount.update({
    where: { id: existing.id },
    data: {
      name: cleaned.name,
      provider: nextProvider,
      clientId: cleaned.clientId,
      ...(input.clientSecret?.trim()
        ? { clientSecretEncrypted: encryptSecret(input.clientSecret.trim(), encryptionKey()) }
        : {}),
      tenantId: nextProvider === 'microsoft' ? merged.tenantId!.trim() : null,
      zohoDataCenter: nextProvider === 'zoho' ? merged.zohoDataCenter : null,
      senderName: cleaned.senderName,
      isDefault: merged.isDefault === true,
      enabled: merged.enabled !== false,
      ...(credentialsChanged
        ? {
            connectionStatus: 'not_connected' as const,
            connectedAddress: null,
            refreshTokenEncrypted: null,
            accessTokenEncrypted: null,
            accessTokenExpiresAt: null,
            zohoAccountId: null,
          }
        : {}),
    },
    include: { _count: { select: { forms: true } } },
  });
  if (updated.isDefault) await clearOtherDefaults(organizationId, updated.id);
  await writeAudit({
    organizationId,
    actorType: 'user',
    actorUserId: userId,
    action: 'email_account.update',
    targetType: 'email_account',
    targetId: updated.id,
    metadata: { name: updated.name, provider: updated.provider },
  });
  await recordStaffAudit({
    organizationId: organizationId,
    actorUserId: userId,
    action: 'email_account.update',
    targetType: 'email_account',
    targetId: updated.id,
    summary: 'email_account.update',
  });
  return toPublic(updated);
}

/** Clear a deleted account id from assignment rule email overrides. Keeps subject/body. */
export function scrubAccountFromRules(
  rules: unknown,
  accountId: string,
): { rules: unknown; changed: boolean } {
  if (!Array.isArray(rules)) return { rules, changed: false };
  let changed = false;
  const next = rules.map((rule) => {
    if (!rule || typeof rule !== 'object' || Array.isArray(rule)) return rule;
    const current = rule as Record<string, unknown>;
    const email = current.email;
    if (!email || typeof email !== 'object' || Array.isArray(email)) return rule;
    const emailRow = email as Record<string, unknown>;
    if (emailRow.accountId !== accountId) return rule;
    changed = true;
    return { ...current, email: { ...emailRow, accountId: null } };
  });
  return { rules: next, changed };
}

export async function deleteAccount(organizationId: string, userId: string, id: string) {
  const existing = await prisma.emailAccount.findFirst({ where: { organizationId, id } });
  if (!existing) throw notFound('Email account not found.');

  await prisma.$transaction(async (tx) => {
    await tx.contestEmailLog.updateMany({
      where: {
        organizationId,
        accountId: id,
        status: { in: ['pending', 'queued'] },
      },
      data: {
        status: 'failed',
        reason: 'Sending account was deleted.',
      },
    });
    await tx.contestRegistrationForm.updateMany({
      where: { organizationId, emailAccountId: id },
      data: { emailAccountId: null },
    });
    const forms = await tx.contestRegistrationForm.findMany({
      where: { organizationId },
      select: { id: true, rules: true },
    });
    for (const form of forms) {
      const scrubbed = scrubAccountFromRules(form.rules, id);
      if (!scrubbed.changed) continue;
      await tx.contestRegistrationForm.update({
        where: { id: form.id },
        data: { rules: scrubbed.rules as Prisma.InputJsonValue },
      });
    }
    await tx.emailAccount.delete({ where: { id: existing.id } });
  });

  await writeAudit({
    organizationId,
    actorType: 'user',
    actorUserId: userId,
    action: 'email_account.delete',
    targetType: 'email_account',
    targetId: id,
    metadata: { name: existing.name },
  });
  await recordStaffAudit({
    organizationId: organizationId,
    actorUserId: userId,
    action: 'email_account.delete',
    targetType: 'email_account',
    targetId: id,
    summary: 'email_account.delete',
  });
  return { deleted: true as const };
}

export async function beginConnect(organizationId: string, userId: string, id: string) {
  const account = await prisma.emailAccount.findFirst({ where: { organizationId, id } });
  if (!account) throw notFound('Email account not found.');
  const state = randomBytes(32).toString('base64url');
  const codeVerifier = randomBytes(32).toString('base64url');
  await prisma.emailOAuthState.deleteMany({
    where: { organizationId, accountId: account.id, usedAt: null },
  });
  await prisma.emailOAuthState.create({
    data: {
      organizationId,
      accountId: account.id,
      userId,
      stateHash: hashState(state),
      codeVerifierEncrypted: encryptSecret(codeVerifier, encryptionKey()),
      expiresAt: new Date(Date.now() + STATE_TTL_MS),
    },
  });
  const url = await buildAuthorizationUrl({
    provider: account.provider,
    tenantId: account.tenantId,
    zohoDataCenter: account.zohoDataCenter,
    clientId: account.clientId,
    redirectUri: oauthRedirectUri(),
    state,
    codeVerifier,
  });
  return { url: url.toString() };
}

export async function completeConnect(currentUrl: URL): Promise<string> {
  const state = currentUrl.searchParams.get('state') ?? '';
  const fail = (reason: string) => adminEmailAccountsUrl({ email: 'error', reason });
  if (!state || currentUrl.searchParams.get('error')) {
    return fail(
      currentUrl.searchParams.get('error_description') || 'The provider declined the connection.',
    );
  }
  const row = await prisma.emailOAuthState.findFirst({
    where: { stateHash: hashState(state) },
    include: { account: true },
  });
  if (!row || row.usedAt || row.expiresAt.getTime() < Date.now()) {
    return fail('That connection expired. Start it again.');
  }
  const claimed = await prisma.emailOAuthState.updateMany({
    where: { id: row.id, usedAt: null },
    data: { usedAt: new Date() },
  });
  if (claimed.count !== 1) return fail('That connection was already used.');

  return withTenant(row.organizationId, async () => {
    try {
      const secret = decryptSecret(row.account.clientSecretEncrypted, encryptionKey());
      const verifier = decryptSecret(row.codeVerifierEncrypted, encryptionKey());
      const tokens = await exchangeAuthorizationCode({
        provider: row.account.provider,
        tenantId: row.account.tenantId,
        zohoDataCenter: row.account.zohoDataCenter,
        clientId: row.account.clientId,
        clientSecret: secret,
        redirectUri: oauthRedirectUri(),
        currentUrl,
        expectedState: state,
        codeVerifier: verifier,
      });
      const mailbox = await mailboxAddress({
        provider: row.account.provider,
        accessToken: tokens.accessToken,
        zohoDataCenter: row.account.zohoDataCenter,
      });
      await prisma.emailAccount.update({
        where: { id: row.accountId },
        data: {
          connectionStatus: 'connected',
          connectedAddress: mailbox.address,
          zohoAccountId: mailbox.zohoAccountId,
          refreshTokenEncrypted: tokens.refreshToken
            ? encryptSecret(tokens.refreshToken, encryptionKey())
            : row.account.refreshTokenEncrypted,
          accessTokenEncrypted: encryptSecret(tokens.accessToken, encryptionKey()),
          accessTokenExpiresAt: tokens.expiresAt,
          lastTestError: null,
        },
      });
      await writeAudit({
        organizationId: row.organizationId,
        actorType: 'user',
        actorUserId: row.userId,
        action: 'email_account.connect',
        targetType: 'email_account',
        targetId: row.accountId,
        metadata: { provider: row.account.provider },
      });
      await recordStaffAudit({
        organizationId: row.organizationId,
        actorUserId: row.userId,
        action: 'email_account.connect',
        targetType: 'email_account',
        targetId: row.accountId,
        summary: 'email_account.connect',
      });
      return adminEmailAccountsUrl({ email: 'connected' });
    } catch (err) {
      const reason = err instanceof Error ? err.message : 'Could not connect the mailbox.';
      return fail(reason.slice(0, 180));
    }
  });
}

/** Refresh under a row lock so two sends cannot rotate the same refresh token. */
export async function accessTokenFor(
  accountId: string,
  organizationId: string,
): Promise<{
  account: EmailAccount;
  accessToken: string;
}> {
  return prisma.$transaction(
    async (tx) => {
      await tx.$executeRawUnsafe(
        'SELECT id FROM email_accounts WHERE id = $1::uuid AND organization_id = $2::uuid FOR UPDATE',
        accountId,
        organizationId,
      );
      const account = await tx.emailAccount.findFirst({ where: { id: accountId, organizationId } });
      if (!account) throw notFound('Email account not found.');
      if (!account.enabled) throw badRequest('This account is turned off.');
      if (account.connectionStatus !== 'connected' || !account.refreshTokenEncrypted) {
        throw badRequest('Connect this account before sending.');
      }
      const fresh =
        account.accessTokenEncrypted &&
        account.accessTokenExpiresAt &&
        account.accessTokenExpiresAt.getTime() > Date.now() + 60_000;
      if (fresh && account.accessTokenEncrypted) {
        return {
          account,
          accessToken: decryptSecret(account.accessTokenEncrypted, encryptionKey()),
        };
      }
      try {
        const secret = decryptSecret(account.clientSecretEncrypted, encryptionKey());
        const refresh = decryptSecret(account.refreshTokenEncrypted, encryptionKey());
        const tokens = await refreshAccessToken({
          provider: account.provider,
          tenantId: account.tenantId,
          zohoDataCenter: account.zohoDataCenter,
          clientId: account.clientId,
          clientSecret: secret,
          refreshToken: refresh,
        });
        await tx.emailAccount.update({
          where: { id: account.id },
          data: {
            accessTokenEncrypted: encryptSecret(tokens.accessToken, encryptionKey()),
            accessTokenExpiresAt: tokens.expiresAt,
            refreshTokenEncrypted: encryptSecret(tokens.refreshToken ?? refresh, encryptionKey()),
            connectionStatus: 'connected',
            lastTestError: null,
          },
        });
        return { account, accessToken: tokens.accessToken };
      } catch (err) {
        if (err instanceof RefreshRevokedError) {
          await tx.emailAccount.update({
            where: { id: account.id },
            data: { connectionStatus: 'needs_reconnect', lastTestError: err.message.slice(0, 500) },
          });
        }
        throw err;
      }
    },
    { timeout: 20_000 },
  );
}

export async function deliverMessage(
  organizationId: string,
  accountId: string,
  message: OutboundMessage,
): Promise<SendResult> {
  if (emailTransport() === 'log') {
    console.info(
      `[mail] log transport subject="${message.subject.slice(0, 80)}" to=${maskAddress(message.to)}`,
    );
    return { status: 'sent' };
  }
  let token: { account: EmailAccount; accessToken: string };
  try {
    token = await accessTokenFor(accountId, organizationId);
  } catch (err) {
    if (err instanceof RefreshRevokedError) {
      return { status: 'failed', reason: 'Reconnect this account in Settings.', reconnect: true };
    }
    if (err instanceof RetryableMailError) {
      return { status: 'failed', reason: err.message, retry: true };
    }
    const reason = err instanceof Error ? err.message : 'Could not use this account.';
    return { status: 'failed', reason };
  }
  const fromAddress = token.account.connectedAddress;
  if (!fromAddress) {
    return { status: 'failed', reason: 'Reconnect this account in Settings.', reconnect: true };
  }
  const sendOnce = () =>
    sendWithProvider({
      provider: token.account.provider,
      accessToken: token.accessToken,
      zohoDataCenter: token.account.zohoDataCenter,
      zohoAccountId: token.account.zohoAccountId,
      message: { ...message, fromAddress, fromName: token.account.senderName },
    });
  let result = await sendOnce();
  if (result.status === 'failed' && result.reconnect) {
    try {
      token = await accessTokenFor(accountId, organizationId);
      result = await sendOnce();
    } catch (err) {
      if (err instanceof RefreshRevokedError) {
        return { status: 'failed', reason: 'Reconnect this account in Settings.', reconnect: true };
      }
      if (err instanceof RetryableMailError)
        return { status: 'failed', reason: err.message, retry: true };
    }
  }
  return result;
}

export async function sendTest(organizationId: string, id: string, toAddress: string) {
  const account = await prisma.emailAccount.findFirst({ where: { organizationId, id } });
  if (!account) throw notFound('Email account not found.');
  if (account.connectionStatus !== 'connected') {
    throw badRequest('Connect this account before sending a test.');
  }
  const to = toAddress.trim();
  if (!to)
    throw badRequest('Enter an email address for the test.', { to: 'Enter an email address.' });
  const result = await deliverMessage(organizationId, account.id, {
    fromName: account.senderName,
    fromAddress: account.connectedAddress ?? '',
    to,
    subject: 'BrainPulses test email',
    html: `<p>This is a test from BrainPulses to <strong>${to.replaceAll('<', '&lt;')}</strong>. If you can read it, this mailbox can send registration emails.</p>`,
    text: `This is a test from BrainPulses to ${to}. If you can read it, this mailbox can send registration emails.`,
    images: [],
  });
  await prisma.emailAccount.update({
    where: { id: account.id },
    data: {
      lastTestAt: new Date(),
      lastTestError: result.status === 'sent' ? null : result.reason.slice(0, 500),
    },
  });
  if (result.status !== 'sent') {
    throw badRequest(result.reason);
  }
  return { sent: true as const };
}

export async function defaultAccountId(organizationId: string): Promise<string | null> {
  const row = await prisma.emailAccount.findFirst({
    where: { organizationId, isDefault: true, enabled: true, connectionStatus: 'connected' },
    select: { id: true },
  });
  return row?.id ?? null;
}

export type AccountWhere = Prisma.EmailAccountWhereInput;
