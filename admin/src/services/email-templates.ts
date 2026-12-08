import { apiGetData, apiPostData, apiRequest } from '@/lib/api-client';

export type EmailTemplate = {
  id: string;
  name: string;
  html: string;
  variables: string[];
  createdAt: string;
  updatedAt: string;
};

export function listEmailTemplates(signal?: AbortSignal) {
  return apiGetData<EmailTemplate[]>('/api/settings/email-templates', { signal });
}

export function getEmailTemplate(id: string, signal?: AbortSignal) {
  return apiGetData<EmailTemplate>(`/api/settings/email-templates/${id}`, { signal });
}

export function sendEmailTemplateTest(body: {
  to: string;
  html: string;
  subject?: string;
  formId?: string | null;
}) {
  return apiPostData<{ sent: true }>('/api/settings/email-templates/test', body);
}

export function createEmailTemplate(body: { name: string; html: string }) {
  return apiPostData<EmailTemplate>('/api/settings/email-templates', body);
}

export function updateEmailTemplate(id: string, body: { name?: string; html?: string }) {
  return apiRequest<{ data: EmailTemplate }>(`/api/settings/email-templates/${id}`, {
    method: 'PUT',
    body: JSON.stringify(body),
  }).then((response) => response.data);
}

export function deleteEmailTemplate(id: string, password: string) {
  return apiRequest<{ data: { deleted: true } }>(`/api/settings/email-templates/${id}`, {
    method: 'DELETE',
    body: JSON.stringify({ password }),
  }).then((response) => response.data);
}
