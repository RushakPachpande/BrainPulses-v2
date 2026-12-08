import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { toast } from 'sonner';
import { EmailBodyEditor } from '@/components/email-body-editor';
import { insertVariableAtInput } from '@/lib/insert-at-caret';
import { showStoredEmailImages } from '@/components/email-body-images';
import { VariableInsertMenu } from '@/components/variable-insert-menu';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Field, FieldLabel } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Switch } from '@/components/ui/switch';
import { useAuth } from '@/contexts/auth-context';
import { ApiError } from '@/lib/api-client';
import type { FormField } from '@/lib/contest-form';
import { variableGroupsForFields, type ActivityKind } from '@/lib/email-variables';
import { adminQueryKeys } from '@/lib/query-keys';
import { useOrgId } from '@/hooks/use-org-id';
import { listEmailAccounts } from '@/services/email-accounts';
import { listEmailTemplates } from '@/services/email-templates';
import {
  emailNeedsNewTab,
  openEmailPreviewTab,
  prepareEmailPreviewHtml,
} from '@/lib/email-preview';
import { previewContestEmail, sendContestEmailTest } from '@/services/contest-forms';

const NONE = '__default__';

export function RegistrationEmailCard({
  formId,
  enabled,
  subject,
  body,
  accountId,
  fields = [],
  activityKinds,
  onChange,
}: {
  formId?: string;
  enabled: boolean;
  subject: string;
  body: string;
  accountId: string | null;
  fields?: FormField[];
  activityKinds?: ActivityKind[];
  onChange: (next: {
    emailEnabled?: boolean;
    emailSubject?: string;
    emailBody?: string;
    emailAccountId?: string | null;
  }) => void;
}) {
  const auth = useAuth();
  const orgId = useOrgId();
  const testToId = useId();
  const subjectRef = useRef<HTMLInputElement>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const previewRef = useRef<HTMLDivElement>(null);
  const iframeRef = useRef<HTMLIFrameElement>(null);
  const [busy, setBusy] = useState(false);
  const [templateId, setTemplateId] = useState('');
  const [testTo, setTestTo] = useState(() =>
    auth.status === 'authenticated' ? auth.user.email : '',
  );
  const accounts = useQuery({
    queryKey: adminQueryKeys.emailAccounts(orgId),
    queryFn: ({ signal }) => listEmailAccounts(signal),
    enabled: Boolean(orgId),
  });
  const templates = useQuery({
    queryKey: adminQueryKeys.emailTemplates(orgId),
    queryFn: ({ signal }) => listEmailTemplates(signal),
    enabled: Boolean(orgId),
  });
  const groups = useMemo(
    () => variableGroupsForFields(fields, activityKinds),
    [activityKinds, fields],
  );
  const designed = /<style\b/i.test(body) || /<!DOCTYPE/i.test(body) || /<html\b/i.test(body);

  useEffect(() => {
    if (previewRef.current) showStoredEmailImages(previewRef.current);
  }, [preview]);

  useEffect(() => {
    if (!iframeRef.current || !preview || !designed) return;
    iframeRef.current.srcdoc = preview;
  }, [designed, preview]);

  async function showPreview(html: string) {
    const prepared = await prepareEmailPreviewHtml(html);
    if (emailNeedsNewTab(html)) {
      const opened = await openEmailPreviewTab(prepared);
      if (!opened) toast.error('Allow pop-ups to preview this email.');
      setPreview(null);
      return;
    }
    setPreview(prepared);
  }

  async function onPreview() {
    if (!formId) {
      await showPreview(body);
      return;
    }
    setBusy(true);
    try {
      const rendered = await previewContestEmail(formId, { subject, body, accountId });
      await showPreview(rendered.html);
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'Could not preview the email.');
    } finally {
      setBusy(false);
    }
  }

  async function onTest() {
    if (!formId) {
      toast.error('Save the form before sending a test.');
      return;
    }
    const to = testTo.trim();
    if (!to) {
      toast.error('Enter an email address for the test.');
      return;
    }
    setBusy(true);
    try {
      await sendContestEmailTest(formId, { subject, body, accountId, to });
      toast.success(`Test email sent to ${to}.`);
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'Could not send the test.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card>
      <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <CardTitle>Registration email</CardTitle>
          <CardDescription>
            Sent after someone registers, and when an admin adds them. A rule with its own email
            replaces this text.
          </CardDescription>
        </div>
        <label className="flex items-center gap-2 text-sm">
          Send registration email
          <Switch
            checked={enabled}
            onCheckedChange={(checked) => onChange({ emailEnabled: checked })}
          />
        </label>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        <Field>
          <FieldLabel>Send from</FieldLabel>
          <Select
            value={accountId ?? NONE}
            onValueChange={(value) => onChange({ emailAccountId: value === NONE ? null : value })}
          >
            <SelectTrigger aria-label="Send from">
              <SelectValue placeholder="Default account" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={NONE}>Default account</SelectItem>
              {(accounts.data ?? []).map((account) => (
                <SelectItem key={account.id} value={account.id}>
                  {account.name}
                  {account.connectedAddress ? ` (${account.connectedAddress})` : ''}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </Field>
        {(templates.data?.length ?? 0) > 0 ? (
          <Field>
            <FieldLabel>Apply template</FieldLabel>
            <Select
              value={templateId}
              onValueChange={(value) => {
                const chosen = templates.data?.find((item) => item.id === value);
                if (!chosen) return;
                setTemplateId(chosen.id);
                onChange({ emailBody: chosen.html });
                toast.success(`Copied “${chosen.name}” into this email.`);
              }}
            >
              <SelectTrigger aria-label="Apply template" className="w-full">
                <SelectValue placeholder="Copy from library…" />
              </SelectTrigger>
              <SelectContent>
                {(templates.data ?? []).map((template) => (
                  <SelectItem key={template.id} value={template.id}>
                    {template.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Field>
        ) : null}
        <Field>
          <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2">
            <FieldLabel htmlFor="registration-email-subject" className="mb-0">
              Subject
            </FieldLabel>
            <VariableInsertMenu
              groups={groups}
              onInsert={(token) =>
                insertVariableAtInput(subjectRef.current, token, subject, (next) =>
                  onChange({ emailSubject: next }),
                )
              }
            />
          </div>
          <Input
            ref={subjectRef}
            id="registration-email-subject"
            value={subject}
            maxLength={160}
            onChange={(event) => onChange({ emailSubject: event.target.value })}
          />
        </Field>
        <Field>
          <FieldLabel>Body</FieldLabel>
          <EmailBodyEditor
            value={body}
            fields={fields}
            activityKinds={activityKinds}
            onChange={(html) => onChange({ emailBody: html })}
          />
        </Field>
        <Field>
          <FieldLabel htmlFor={testToId}>Send test to</FieldLabel>
          <Input
            id={testToId}
            type="email"
            autoComplete="email"
            value={testTo}
            onChange={(event) => setTestTo(event.target.value)}
            placeholder="name@example.com"
          />
        </Field>
        <div className="flex flex-wrap gap-2">
          <Button type="button" variant="outline" disabled={busy} onClick={() => void onPreview()}>
            Preview
          </Button>
          <Button
            type="button"
            variant="outline"
            disabled={busy || !testTo.trim()}
            onClick={() => void onTest()}
          >
            Send test
          </Button>
        </div>
        {preview ? (
          designed ? (
            <iframe
              ref={iframeRef}
              title="Email preview"
              sandbox=""
              className="h-80 w-full rounded-lg border border-border bg-white"
              srcDoc={preview}
            />
          ) : (
            <div
              ref={previewRef}
              className="rounded-lg border border-border bg-card p-4 text-sm"
              dangerouslySetInnerHTML={{ __html: preview }}
            />
          )
        ) : null}
      </CardContent>
    </Card>
  );
}
