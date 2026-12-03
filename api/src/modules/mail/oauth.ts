import * as oauth from 'oauth4webapi';
import type { EmailProvider, ZohoDataCenter } from '#prisma';
import { plainProviderError } from './config.js';

export type ProviderTokens = {
  accessToken: string;
  refreshToken: string | null;
  expiresAt: Date | null;
};

export type AuthServer = {
  issuer: string;
  authorizationEndpoint: string;
  tokenEndpoint: string;
};

const ZOHO_ACCOUNTS: Record<ZohoDataCenter, string> = {
  com: 'https://accounts.zoho.com',
  eu: 'https://accounts.zoho.eu',
  in: 'https://accounts.zoho.in',
  com_au: 'https://accounts.zoho.com.au',
  jp: 'https://accounts.zoho.jp',
  ca: 'https://accounts.zohocloud.ca',
  sa: 'https://accounts.zoho.sa',
};

const ZOHO_MAIL: Record<ZohoDataCenter, string> = {
  com: 'https://mail.zoho.com',
  eu: 'https://mail.zoho.eu',
  in: 'https://mail.zoho.in',
  com_au: 'https://mail.zoho.com.au',
  jp: 'https://mail.zoho.jp',
  ca: 'https://mail.zohocloud.ca',
  sa: 'https://mail.zoho.sa',
};

export function zohoAccountsHost(dc: ZohoDataCenter): string {
  return ZOHO_ACCOUNTS[dc];
}

export function zohoMailHost(dc: ZohoDataCenter): string {
  return ZOHO_MAIL[dc];
}

export function authServer(
  provider: EmailProvider,
  tenantId: string | null,
  zohoDataCenter: ZohoDataCenter | null,
): AuthServer {
  if (provider === 'microsoft') {
    const tenant = tenantId?.trim() || 'common';
    const issuer = `https://login.microsoftonline.com/${tenant}/v2.0`;
    return {
      issuer,
      authorizationEndpoint: `https://login.microsoftonline.com/${tenant}/oauth2/v2.0/authorize`,
      tokenEndpoint: `https://login.microsoftonline.com/${tenant}/oauth2/v2.0/token`,
    };
  }
  if (provider === 'google') {
    return {
      issuer: 'https://accounts.google.com',
      authorizationEndpoint: 'https://accounts.google.com/o/oauth2/v2/auth',
      tokenEndpoint: 'https://oauth2.googleapis.com/token',
    };
  }
  const host = zohoAccountsHost(zohoDataCenter ?? 'com');
  return {
    issuer: host,
    authorizationEndpoint: `${host}/oauth/v2/auth`,
    tokenEndpoint: `${host}/oauth/v2/token`,
  };
}

export function providerScopes(provider: EmailProvider): string {
  if (provider === 'microsoft') return 'offline_access Mail.Send User.Read';
  if (provider === 'google') return 'https://www.googleapis.com/auth/gmail.send email';
  return 'ZohoMail.messages.CREATE,ZohoMail.accounts.READ';
}

function asMetadata(server: AuthServer): oauth.AuthorizationServer {
  return {
    issuer: server.issuer,
    authorization_endpoint: server.authorizationEndpoint,
    token_endpoint: server.tokenEndpoint,
  };
}

export async function buildAuthorizationUrl(input: {
  provider: EmailProvider;
  tenantId: string | null;
  zohoDataCenter: ZohoDataCenter | null;
  clientId: string;
  redirectUri: string;
  state: string;
  codeVerifier: string;
}): Promise<URL> {
  const server = authServer(input.provider, input.tenantId, input.zohoDataCenter);
  const challenge = await oauth.calculatePKCECodeChallenge(input.codeVerifier);
  const url = new URL(server.authorizationEndpoint);
  url.searchParams.set('client_id', input.clientId);
  url.searchParams.set('redirect_uri', input.redirectUri);
  url.searchParams.set('response_type', 'code');
  url.searchParams.set('scope', providerScopes(input.provider));
  url.searchParams.set('state', input.state);
  url.searchParams.set('code_challenge', challenge);
  url.searchParams.set('code_challenge_method', 'S256');
  if (input.provider === 'google' || input.provider === 'zoho') {
    url.searchParams.set('access_type', 'offline');
    url.searchParams.set('prompt', 'consent');
  }
  return url;
}

function clientAuth(secret: string) {
  return oauth.ClientSecretPost(secret);
}

function tokensFrom(result: oauth.TokenEndpointResponse): ProviderTokens {
  const expiresAt =
    typeof result.expires_in === 'number' ? new Date(Date.now() + result.expires_in * 1000) : null;
  return {
    accessToken: result.access_token,
    refreshToken: result.refresh_token ?? null,
    expiresAt,
  };
}

export async function exchangeAuthorizationCode(input: {
  provider: EmailProvider;
  tenantId: string | null;
  zohoDataCenter: ZohoDataCenter | null;
  clientId: string;
  clientSecret: string;
  redirectUri: string;
  currentUrl: URL;
  expectedState: string;
  codeVerifier: string;
}): Promise<ProviderTokens> {
  const server = authServer(input.provider, input.tenantId, input.zohoDataCenter);
  const as = asMetadata(server);
  const client: oauth.Client = { client_id: input.clientId };
  let params: URLSearchParams;
  try {
    params = oauth.validateAuthResponse(as, client, input.currentUrl, input.expectedState);
  } catch (err) {
    const description =
      err && typeof err === 'object' && 'error_description' in err
        ? String((err as { error_description?: string }).error_description || '')
        : '';
    throw new Error(
      description || (err instanceof Error ? err.message : 'The provider declined the connection.'),
      { cause: err },
    );
  }
  const response = await oauth.authorizationCodeGrantRequest(
    as,
    client,
    clientAuth(input.clientSecret),
    params,
    input.redirectUri,
    input.codeVerifier,
  );
  const body = await response.clone().text();
  if (!response.ok) {
    throw new Error(plainProviderError(response.status, body));
  }
  const result = await oauth.processAuthorizationCodeResponse(as, client, response);
  return tokensFrom(result);
}

export class RefreshRevokedError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'RefreshRevokedError';
  }
}

export class RetryableMailError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'RetryableMailError';
  }
}

const REVOKED = /invalid_grant|interaction_required|consent_required|invalid_client|unauthorized/i;

export async function refreshAccessToken(input: {
  provider: EmailProvider;
  tenantId: string | null;
  zohoDataCenter: ZohoDataCenter | null;
  clientId: string;
  clientSecret: string;
  refreshToken: string;
}): Promise<ProviderTokens> {
  const server = authServer(input.provider, input.tenantId, input.zohoDataCenter);
  const as = asMetadata(server);
  const client: oauth.Client = { client_id: input.clientId };
  let response: Response;
  try {
    response = await oauth.refreshTokenGrantRequest(
      as,
      client,
      clientAuth(input.clientSecret),
      input.refreshToken,
    );
  } catch (err) {
    throw new RetryableMailError(
      err instanceof Error ? err.message : 'The mail provider did not respond.',
    );
  }
  const body = await response.clone().text();
  if (!response.ok) {
    const reason = plainProviderError(response.status, body);
    if (response.status === 429 || response.status >= 500) throw new RetryableMailError(reason);
    if (REVOKED.test(reason) || response.status === 400 || response.status === 401) {
      throw new RefreshRevokedError(reason);
    }
    throw new RefreshRevokedError(reason);
  }
  const result = await oauth.processRefreshTokenResponse(as, client, response);
  const tokens = tokensFrom(result);
  if (!tokens.refreshToken) tokens.refreshToken = input.refreshToken;
  return tokens;
}
