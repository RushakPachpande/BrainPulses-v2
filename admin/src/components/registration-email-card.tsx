import { useEffect, useId, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { toast } from 'sonner';
import { EmailBodyEditor } from '@/components/email-body-editor';
import { showStoredEmailImages } from '@/components/email-body-images';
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
import { adminQueryKeys } from '@/lib/query-keys';
import { useOrgId } from '@/hooks/use-org-id';
import { listEmailAccounts } from '@/services/email-accounts';
import { previewContestEmail, sendContestEmailTest } from '@/services/contest-forms';

const NONE = '__default__';

export function RegistrationEmailCard({
  formId,
  enabled,
  subject,
  body,
  accountId,
  onChange,
}: {
  formId?: string;
  enabled: boolean;
  subject: string;
  body: string;
  accountId: string | null;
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
  const [preview, setPreview] = useState<string | null>(null);
  const previewRef = useRef<HTMLDivElement>(null);
  const [busy, setBusy] = useState(false);
  const [testTo, setTestTo] = useState(() =>
    auth.status === 'authenticated' ? auth.user.email : '',
  );
  const accounts = useQuery({
    queryKey: adminQueryKeys.emailAccounts(orgId),
    queryFn: ({ signal }) => listEmailAccounts(signal),
    enabled: Boolean(orgId),
  });

  useEffect(() => {
    if (previewRef.current) showStoredEmailImages(previewRef.current);
  }, [preview]);

  async function onPreview() {
    if (!formId) {
      setPreview(body);
      return;
    }
    setBusy(true);
    try {
      const rendered = await previewContestEmail(formId, { subject, body, accountId });
      setPreview(rendered.html);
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
        <Field>
          <FieldLabel htmlFor="registration-email-subject">Subject</FieldLabel>
          <Input
            id="registration-email-subject"
            value={subject}
            maxLength={160}
            onChange={(event) => onChange({ emailSubject: event.target.value })}
          />
        </Field>
        <Field>
          <FieldLabel>Body</FieldLabel>
          <EmailBodyEditor value={body} onChange={(html) => onChange({ emailBody: html })} />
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
          <div
            ref={previewRef}
            className="rounded-lg border border-border bg-card p-4 text-sm"
            dangerouslySetInnerHTML={{ __html: preview }}
          />
        ) : null}
      </CardContent>
    </Card>
  );
}
