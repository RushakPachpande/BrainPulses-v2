import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useId, useState, type FormEvent } from 'react';
import { useSearchParams } from 'react-router';
import { MailIcon, PencilIcon, PlusIcon, SendIcon, Trash2Icon } from 'lucide-react';
import { toast } from 'sonner';
import { StatusPill } from '@/components/status-pill';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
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
import { confirmSensitiveDelete, useConfirm } from '@/components/use-confirm';
import { useAuth } from '@/contexts/auth-context';
import { ApiError } from '@/lib/api-client';
import { canManageUsersOrSettings } from '@/lib/access';
import { adminQueryKeys } from '@/lib/query-keys';
import { useOrgId } from '@/hooks/use-org-id';
import {
  connectEmailAccount,
  createEmailAccount,
  deleteEmailAccount,
  listEmailAccounts,
  testEmailAccount,
  updateEmailAccount,
  type EmailAccount,
  type EmailProvider,
  type ZohoDataCenter,
} from '@/services/email-accounts';

const PROVIDERS: { id: EmailProvider; title: string; detail: string }[] = [
  {
    id: 'microsoft',
    title: 'Microsoft 365',
    detail: 'Company mailbox. Sign in with Microsoft.',
  },
  {
    id: 'google',
    title: 'Gmail',
    detail: 'Google mailbox. Sign in with Google.',
  },
  {
    id: 'zoho',
    title: 'Zoho Mail',
    detail: 'Zoho mailbox. Sign in with Zoho.',
  },
];

const ZOHO_CENTERS: { id: ZohoDataCenter; label: string }[] = [
  { id: 'com', label: 'United States (.com)' },
  { id: 'eu', label: 'Europe (.eu)' },
  { id: 'in', label: 'India (.in)' },
  { id: 'com_au', label: 'Australia (.com.au)' },
  { id: 'jp', label: 'Japan (.jp)' },
  { id: 'ca', label: 'Canada (.ca)' },
  { id: 'sa', label: 'Saudi Arabia (.sa)' },
];

type Draft = {
  name: string;
  provider: EmailProvider;
  clientId: string;
  clientSecret: string;
  tenantId: string;
  zohoDataCenter: ZohoDataCenter;
  senderName: string;
  isDefault: boolean;
  secretExpiresOn: string;
};

const emptyDraft = (): Draft => ({
  name: '',
  provider: 'microsoft',
  clientId: '',
  clientSecret: '',
  tenantId: '',
  zohoDataCenter: 'com',
  senderName: '',
  isDefault: false,
  secretExpiresOn: '',
});

function statusTone(account: EmailAccount) {
  if (account.connectionStatus === 'connected' && !account.lastTestError) return 'ok' as const;
  if (account.connectionStatus === 'needs_reconnect' || account.lastTestError) return 'er' as const;
  return 'gy' as const;
}

function statusLabel(account: EmailAccount) {
  if (account.lastTestError) return 'Test failed';
  if (account.connectionStatus === 'connected') return 'Connected';
  if (account.connectionStatus === 'needs_reconnect') return 'Needs reconnect';
  return 'Not connected';
}

export function EmailAccountsPage() {
  const auth = useAuth();
  const orgId = useOrgId();
  const canManage = canManageUsersOrSettings(
    auth.status === 'authenticated' ? auth.membership : null,
  );
  const queryClient = useQueryClient();
  const confirm = useConfirm();
  const [params, setParams] = useSearchParams();
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState<EmailAccount | null>(null);
  const [draft, setDraft] = useState<Draft>(emptyDraft);
  const [saving, setSaving] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [testAccount, setTestAccount] = useState<EmailAccount | null>(null);
  const [testTo, setTestTo] = useState('');
  const formId = useId();
  const testFormId = useId();
  const adminEmail = auth.status === 'authenticated' ? auth.user.email : '';

  const accountsQuery = useQuery({
    queryKey: adminQueryKeys.emailAccounts(orgId),
    queryFn: ({ signal }) => listEmailAccounts(signal),
    enabled: Boolean(orgId),
  });

  useEffect(() => {
    const email = params.get('email');
    if (!email) return;
    if (email === 'connected') toast.success('Mailbox connected.');
    else toast.error(params.get('reason') || 'Could not connect the mailbox.');
    params.delete('email');
    params.delete('reason');
    setParams(params, { replace: true });
  }, [params, setParams]);

  function refresh() {
    return queryClient.invalidateQueries({ queryKey: adminQueryKeys.emailAccounts(orgId) });
  }

  function openNew() {
    setEditing(null);
    setDraft(emptyDraft());
    setOpen(true);
  }

  function openEdit(account: EmailAccount) {
    setEditing(account);
    setDraft({
      name: account.name,
      provider: account.provider,
      clientId: account.clientId,
      clientSecret: '',
      tenantId: account.tenantId ?? '',
      zohoDataCenter: account.zohoDataCenter ?? 'com',
      senderName: account.senderName,
      isDefault: account.isDefault,
      secretExpiresOn: account.secretExpiresOn ?? '',
    });
    setOpen(true);
  }

  async function onSave(event: FormEvent) {
    event.preventDefault();
    if (!canManage) return;
    setSaving(true);
    try {
      const body = {
        name: draft.name,
        provider: draft.provider,
        clientId: draft.clientId,
        ...(draft.clientSecret.trim() ? { clientSecret: draft.clientSecret.trim() } : {}),
        tenantId: draft.provider === 'microsoft' ? draft.tenantId : null,
        zohoDataCenter: draft.provider === 'zoho' ? draft.zohoDataCenter : null,
        senderName: draft.senderName,
        isDefault: draft.isDefault,
        secretExpiresOn: draft.secretExpiresOn || null,
      };
      const saved = editing
        ? await updateEmailAccount(editing.id, body)
        : await createEmailAccount({ ...body, clientSecret: draft.clientSecret });
      setOpen(false);
      await refresh();
      toast.success('Email account saved.');
      if (saved.connectionStatus !== 'connected') {
        const { url } = await connectEmailAccount(saved.id);
        window.location.assign(url);
      }
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'Could not save the account.');
    } finally {
      setSaving(false);
    }
  }

  async function onConnect(account: EmailAccount) {
    setBusyId(account.id);
    try {
      const { url } = await connectEmailAccount(account.id);
      window.location.assign(url);
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'Could not start the connection.');
      setBusyId(null);
    }
  }

  function openTest(account: EmailAccount) {
    setTestAccount(account);
    setTestTo(adminEmail);
  }

  async function onSendTest(event: FormEvent) {
    event.preventDefault();
    if (!testAccount) return;
    const to = testTo.trim();
    if (!to) {
      toast.error('Enter an email address for the test.');
      return;
    }
    setBusyId(testAccount.id);
    try {
      await testEmailAccount(testAccount.id, to);
      toast.success(`Test email sent to ${to}.`);
      setTestAccount(null);
      await refresh();
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'The test email failed.');
      await refresh();
    } finally {
      setBusyId(null);
    }
  }

  async function onDelete(account: EmailAccount) {
    const password = await confirmSensitiveDelete(confirm, {
      title: `Delete ${account.name}?`,
      description:
        'Removes this mailbox from BrainPulses. This cannot be undone. You can add the same mailbox again later as a new account.',
      details: [
        account.usedByForms > 0
          ? `${account.usedByForms} ${account.usedByForms === 1 ? 'form uses' : 'forms use'} this account and will fall back to the default account.`
          : 'No forms currently send from this account.',
        'Rules that send from this account will use the form or default account instead.',
        'Past Sent, Failed, and Skipped status stays on each form’s people list.',
        'Pending or queued emails for this account are cancelled.',
        'Tokens and secrets are removed. Connect again only if you add a new account.',
      ],
      confirmLabel: 'Delete account',
    });
    if (!password) return;
    try {
      await deleteEmailAccount(account.id, password);
      toast.success('Email account deleted.');
      await refresh();
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'Could not delete the account.');
    }
  }

  async function onMakeDefault(account: EmailAccount) {
    try {
      await updateEmailAccount(account.id, { isDefault: true });
      await refresh();
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'Could not change the default.');
    }
  }

  const accounts = accountsQuery.data ?? [];

  return (
    <div className="flex flex-col gap-4">
      <Card>
        <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
          <div>
            <CardTitle className="flex items-center gap-2">
              <MailIcon aria-hidden />
              Sending accounts
            </CardTitle>
            <CardDescription>
              Mailboxes BrainPulses can send registration emails from. After Connect, access tokens
              renew automatically; reconnect only if the provider revokes access. Client secrets and
              tokens are stored encrypted and never shown again.
            </CardDescription>
          </div>
          <Button type="button" onClick={openNew} disabled={!canManage}>
            <PlusIcon data-icon="inline-start" />
            Add account
          </Button>
        </CardHeader>
        <CardContent className="flex flex-col gap-3">
          {accountsQuery.isPending ? (
            <p className="text-sm text-muted-foreground">Loading accounts…</p>
          ) : null}
          {!accountsQuery.isPending && accounts.length === 0 ? (
            <p className="text-sm text-muted-foreground">No email accounts yet.</p>
          ) : null}
          {accounts.map((account) => (
            <article key={account.id} className="rounded-lg border border-border p-4">
              <div className="flex flex-col gap-3 lg:flex-row lg:items-start lg:justify-between">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="font-medium">{account.name}</h3>
                    <StatusPill
                      value={
                        PROVIDERS.find((item) => item.id === account.provider)?.title ??
                        account.provider
                      }
                      tone="pr"
                    />
                    {account.isDefault ? <StatusPill value="Default" tone="pr" /> : null}
                  </div>
                  <p className="mt-1 text-sm text-muted-foreground">
                    {account.connectedAddress
                      ? `Sends as ${account.connectedAddress}`
                      : 'Not connected yet'}
                  </p>
                  <p className="mt-2 flex flex-wrap items-center gap-2 text-sm">
                    <StatusPill value={statusLabel(account)} tone={statusTone(account)} />
                    {account.lastTestAt ? (
                      <span className="text-muted-foreground">
                        Last test {new Date(account.lastTestAt).toLocaleString()}
                      </span>
                    ) : null}
                    <span className="text-muted-foreground">
                      Used by {account.usedByForms} forms
                    </span>
                  </p>
                  {account.lastTestError ? (
                    <p className="mt-1 text-sm text-destructive" role="alert">
                      {account.lastTestError}
                    </p>
                  ) : null}
                  {account.secretExpiresOn ? (
                    <p className="mt-1 text-sm text-muted-foreground">
                      Client secret expires {account.secretExpiresOn}
                    </p>
                  ) : null}
                </div>
                <div className="flex flex-wrap gap-2">
                  {account.connectionStatus !== 'connected' ? (
                    <Button
                      type="button"
                      variant="outline"
                      disabled={!canManage || busyId === account.id}
                      onClick={() => void onConnect(account)}
                    >
                      Connect
                    </Button>
                  ) : (
                    <Button
                      type="button"
                      variant="outline"
                      disabled={!canManage || busyId === account.id}
                      onClick={() => openTest(account)}
                    >
                      <SendIcon data-icon="inline-start" />
                      Send test
                    </Button>
                  )}
                  <Button
                    type="button"
                    variant="outline"
                    disabled={!canManage}
                    onClick={() => openEdit(account)}
                  >
                    <PencilIcon data-icon="inline-start" />
                    Edit
                  </Button>
                  {!account.isDefault ? (
                    <Button
                      type="button"
                      variant="outline"
                      disabled={!canManage}
                      onClick={() => void onMakeDefault(account)}
                    >
                      Make default
                    </Button>
                  ) : null}
                  <Button
                    type="button"
                    variant="outline"
                    disabled={!canManage}
                    onClick={() => void onDelete(account)}
                  >
                    <Trash2Icon data-icon="inline-start" />
                    Delete
                  </Button>
                </div>
              </div>
            </article>
          ))}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>How accounts are used</CardTitle>
        </CardHeader>
        <CardContent>
          <ul className="list-disc space-y-1 pl-5 text-sm text-muted-foreground">
            <li>Each registration form picks an account. Forms with no choice use the default.</li>
            <li>A rule can send from a different account.</li>
            <li>
              If an account fails, the email shows as failed on the form and can be resent.
              BrainPulses does not switch accounts on its own.
            </li>
          </ul>
        </CardContent>
      </Card>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-xl">
          <DialogHeader>
            <DialogTitle>{editing ? 'Edit email account' : 'Add email account'}</DialogTitle>
            <DialogDescription>
              Emails are sent from this mailbox after you connect it.
            </DialogDescription>
          </DialogHeader>
          <form
            id={formId}
            className="flex flex-col gap-4"
            onSubmit={(event) => void onSave(event)}
          >
            <Field>
              <FieldLabel htmlFor={`${formId}-name`}>Account name</FieldLabel>
              <Input
                id={`${formId}-name`}
                value={draft.name}
                onChange={(event) =>
                  setDraft((current) => ({ ...current, name: event.target.value }))
                }
                required
              />
              <p className="text-xs text-muted-foreground">Only admins see this name.</p>
            </Field>
            <fieldset className="grid gap-2 sm:grid-cols-3">
              <legend className="mb-1 text-sm font-medium">Type</legend>
              {PROVIDERS.map((provider) => (
                <label
                  key={provider.id}
                  className="flex cursor-pointer flex-col gap-1 rounded-lg border border-border p-3 has-checked:border-primary"
                >
                  <span className="flex items-center gap-2 text-sm font-medium">
                    <input
                      type="radio"
                      name={`${formId}-provider`}
                      checked={draft.provider === provider.id}
                      onChange={() =>
                        setDraft((current) => ({ ...current, provider: provider.id }))
                      }
                    />
                    {provider.title}
                  </span>
                  <span className="text-xs text-muted-foreground">{provider.detail}</span>
                </label>
              ))}
            </fieldset>
            {draft.provider === 'microsoft' ? (
              <Field>
                <FieldLabel htmlFor={`${formId}-tenant`}>Tenant ID</FieldLabel>
                <Input
                  id={`${formId}-tenant`}
                  value={draft.tenantId}
                  onChange={(event) =>
                    setDraft((current) => ({ ...current, tenantId: event.target.value }))
                  }
                  required
                />
              </Field>
            ) : null}
            {draft.provider === 'zoho' ? (
              <Field>
                <FieldLabel>Data center</FieldLabel>
                <Select
                  value={draft.zohoDataCenter}
                  onValueChange={(value) =>
                    setDraft((current) => ({ ...current, zohoDataCenter: value as ZohoDataCenter }))
                  }
                >
                  <SelectTrigger aria-label="Zoho data center">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {ZOHO_CENTERS.map((center) => (
                      <SelectItem key={center.id} value={center.id}>
                        {center.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </Field>
            ) : null}
            <div className="grid gap-4 sm:grid-cols-2">
              <Field>
                <FieldLabel htmlFor={`${formId}-client`}>Client ID</FieldLabel>
                <Input
                  id={`${formId}-client`}
                  value={draft.clientId}
                  onChange={(event) =>
                    setDraft((current) => ({ ...current, clientId: event.target.value }))
                  }
                  required
                />
              </Field>
              <Field>
                <FieldLabel htmlFor={`${formId}-secret`}>Client secret</FieldLabel>
                <Input
                  id={`${formId}-secret`}
                  type="password"
                  autoComplete="new-password"
                  value={draft.clientSecret}
                  placeholder={editing ? 'Saved. Enter a new secret to replace it.' : ''}
                  onChange={(event) =>
                    setDraft((current) => ({ ...current, clientSecret: event.target.value }))
                  }
                  required={!editing}
                />
              </Field>
            </div>
            <Field>
              <FieldLabel htmlFor={`${formId}-expires`}>Secret expires on</FieldLabel>
              <Input
                id={`${formId}-expires`}
                type="date"
                value={draft.secretExpiresOn}
                onChange={(event) =>
                  setDraft((current) => ({ ...current, secretExpiresOn: event.target.value }))
                }
              />
            </Field>
            <Field>
              <FieldLabel htmlFor={`${formId}-sender`}>Sender name</FieldLabel>
              <Input
                id={`${formId}-sender`}
                value={draft.senderName}
                onChange={(event) =>
                  setDraft((current) => ({ ...current, senderName: event.target.value }))
                }
                required
              />
            </Field>
            <label className="flex items-center justify-between gap-3 text-sm">
              Make this the default account
              <Switch
                checked={draft.isDefault}
                onCheckedChange={(checked) =>
                  setDraft((current) => ({ ...current, isDefault: checked }))
                }
              />
            </label>
          </form>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" form={formId} disabled={saving || !canManage}>
              {saving ? 'Saving…' : 'Save and connect'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog
        open={Boolean(testAccount)}
        onOpenChange={(next) => {
          if (!next) setTestAccount(null);
        }}
      >
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Send test email</DialogTitle>
            <DialogDescription>
              {testAccount
                ? `Sends a short message from ${testAccount.name}${
                    testAccount.connectedAddress ? ` (${testAccount.connectedAddress})` : ''
                  }.`
                : 'Sends a short message from this mailbox.'}
            </DialogDescription>
          </DialogHeader>
          <form
            id={testFormId}
            className="flex flex-col gap-4"
            onSubmit={(event) => void onSendTest(event)}
          >
            <Field>
              <FieldLabel htmlFor={`${testFormId}-to`}>Send to</FieldLabel>
              <Input
                id={`${testFormId}-to`}
                type="email"
                autoComplete="email"
                value={testTo}
                onChange={(event) => setTestTo(event.target.value)}
                placeholder="name@example.com"
                required
              />
            </Field>
          </form>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setTestAccount(null)}>
              Cancel
            </Button>
            <Button
              type="submit"
              form={testFormId}
              disabled={!canManage || Boolean(busyId) || !testTo.trim()}
            >
              {busyId ? 'Sending…' : 'Send test'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
