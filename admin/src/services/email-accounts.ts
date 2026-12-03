import { apiGetData, apiPostData, apiRequest } from '@/lib/api-client';
import { ApiError } from '@/lib/api-client';

export type EmailProvider = 'microsoft' | 'google' | 'zoho';
export type ZohoDataCenter = 'com' | 'eu' | 'in' | 'com_au' | 'jp' | 'ca' | 'sa';
export type EmailConnectionStatus = 'not_connected' | 'connected' | 'needs_reconnect';

export type EmailAccount = {
  id: string;
  name: string;
  provider: EmailProvider;
  clientId: string;
  hasClientSecret: boolean;
  tenantId: string | null;
  zohoDataCenter: ZohoDataCenter | null;
  senderName: string;
  connectedAddress: string | null;
  isDefault: boolean;
  enabled: boolean;
  connectionStatus: EmailConnectionStatus;
  secretExpiresOn: string | null;
  lastTestAt: string | null;
  lastTestError: string | null;
  usedByForms: number;
};

export type EmailAccountInput = {
  name?: string;
  provider?: EmailProvider;
  clientId?: string;
  clientSecret?: string;
  tenantId?: string | null;
  zohoDataCenter?: ZohoDataCenter | null;
  senderName?: string;
  isDefault?: boolean;
  enabled?: boolean;
  secretExpiresOn?: string | null;
};

export function listEmailAccounts(signal?: AbortSignal) {
  return apiGetData<EmailAccount[]>('/api/settings/email-accounts', { signal });
}

export function createEmailAccount(body: EmailAccountInput & { clientSecret: string }) {
  return apiPostData<EmailAccount>('/api/settings/email-accounts', body);
}

export function updateEmailAccount(id: string, body: EmailAccountInput) {
  return apiRequest<{ data: EmailAccount }>(`/api/settings/email-accounts/${id}`, {
    method: 'PUT',
    body: JSON.stringify(body),
  }).then((response) => response.data);
}

export function deleteEmailAccount(id: string, password: string) {
  return apiRequest<{ data: { deleted: true } }>(`/api/settings/email-accounts/${id}`, {
    method: 'DELETE',
    body: JSON.stringify({ password }),
  }).then((response) => response.data);
}

export function connectEmailAccount(id: string) {
  return apiPostData<{ url: string }>(`/api/settings/email-accounts/${id}/connect`, {});
}

export function testEmailAccount(id: string, to: string) {
  return apiPostData<{ sent: true }>(`/api/settings/email-accounts/${id}/test`, { to });
}

export async function uploadEmailImage(file: File) {
  if (!file.type.startsWith('image/')) {
    throw new ApiError(400, 'VALIDATION_ERROR', 'Choose an image file.');
  }
  const started = await apiPostData<{ id: string }>('/api/files/initiate', {
    originalName: file.name || 'image',
    mimeType: file.type,
    sizeBytes: file.size,
    purpose: 'email',
  });
  await apiRequest(`/api/files/${started.id}/content`, {
    method: 'PUT',
    headers: { 'Content-Type': file.type },
    body: file,
  });
  return started.id;
}
