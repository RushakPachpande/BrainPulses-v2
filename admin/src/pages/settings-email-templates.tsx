import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  DownloadIcon,
  EyeIcon,
  FileCodeIcon,
  PlusIcon,
  RotateCcwIcon,
  UploadIcon,
} from 'lucide-react';
import { toast } from 'sonner';
import { ListPageSkeleton } from '@/components/loading-skeletons';
import { ResponsiveRecords, type RecordColumn } from '@/components/responsive-records';
import { RowActions } from '@/components/row-actions';
import { Toolbar } from '@/components/toolbar';
import { confirmSensitiveDelete, useConfirm } from '@/components/use-confirm';
import { VariableInsertMenu } from '@/components/variable-insert-menu';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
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
import { useAuth } from '@/contexts/auth-context';
import { PageHeaderActions } from '@/contexts/page-header';
import { useContainerNarrow } from '@/hooks/use-container-narrow';
import { useOrgId } from '@/hooks/use-org-id';
import { canManageUsersOrSettings } from '@/lib/access';
import { ApiError } from '@/lib/api-client';
import {
  activityKindsForForm,
  buildSampleTemplateHtml,
  extractVariables,
  SYSTEM_VARIABLE_KEYS,
  variableGroupsForFields,
} from '@/lib/email-variables';
import {
  emailNeedsNewTab,
  fillTemplatePreview,
  openEmailPreviewTab,
  prepareEmailPreviewHtml,
} from '@/lib/email-preview';
import { adminQueryKeys } from '@/lib/query-keys';
import { getContestForm, getContestFormOverview } from '@/services/contest-forms';
import {
  createEmailTemplate,
  deleteEmailTemplate,
  listEmailTemplates,
  sendEmailTemplateTest,
  updateEmailTemplate,
  type EmailTemplate,
} from '@/services/email-templates';

const EMPTY: EmailTemplate[] = [];

const columns: RecordColumn<EmailTemplate>[] = [
  {
    key: 'name',
    label: 'Name',
    placement: 'title',
    render: (row) => <span className="font-medium">{row.name}</span>,
  },
  {
    key: 'variables',
    label: 'Variables',
    placement: 'primary',
    render: (row) =>
      row.variables.length ? (
        <span className="font-mono text-xs text-muted-foreground">
          {row.variables
            .slice(0, 6)
            .map((key) => `{{${key}}}`)
            .join(' ')}
          {row.variables.length > 6 ? ` +${row.variables.length - 6}` : ''}
        </span>
      ) : (
        <span className="text-muted-foreground">None</span>
      ),
  },
  {
    key: 'updatedAt',
    label: 'Updated',
    placement: 'details',
    render: (row) =>
      new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' }).format(
        new Date(row.updatedAt),
      ),
  },
];

export function EmailTemplatesPage() {
  const { narrow, ref } = useContainerNarrow();
  const auth = useAuth();
  const orgId = useOrgId();
  const queryClient = useQueryClient();
  const confirm = useConfirm();
  const membership = auth.status === 'authenticated' ? auth.membership : null;
  const canManage = canManageUsersOrSettings(membership);
  const [search, setSearch] = useState('');
  const [editor, setEditor] = useState<EmailTemplate | 'create' | null>(null);
  const [sampleOpen, setSampleOpen] = useState(false);

  const templatesQuery = useQuery({
    queryKey: adminQueryKeys.emailTemplates(orgId),
    queryFn: ({ signal }) => listEmailTemplates(signal),
    enabled: Boolean(orgId),
  });
  const formsQuery = useQuery({
    queryKey: ['admin', 'contest-forms', orgId],
    queryFn: ({ signal }) => getContestFormOverview(signal),
    enabled: Boolean(orgId),
  });

  const templates = templatesQuery.data ?? EMPTY;
  const forms = (formsQuery.data?.forms ?? []).map((form) => ({
    id: form.id,
    label: form.contestName || 'Untitled form',
  }));
  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return templates;
    return templates.filter(
      (row) => row.name.toLowerCase().includes(q) || row.variables.some((key) => key.includes(q)),
    );
  }, [search, templates]);

  async function onDelete(row: EmailTemplate) {
    if (!canManage) return;
    const password = await confirmSensitiveDelete(confirm, {
      title: `Delete “${row.name}”?`,
      description:
        'Removes this template from the library. Forms that already copied it keep their email.',
      confirmLabel: 'Delete permanently',
    });
    if (!password) return;
    try {
      await deleteEmailTemplate(row.id, password);
      toast.success('Template deleted.');
      await queryClient.invalidateQueries({ queryKey: adminQueryKeys.emailTemplates(orgId) });
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'Could not delete the template.');
    }
  }

  const header = canManage ? (
    <PageHeaderActions>
      <Button type="button" variant="outline" onClick={() => setSampleOpen(true)}>
        <DownloadIcon data-icon="inline-start" />
        Download sample
      </Button>
      <Button type="button" onClick={() => setEditor('create')}>
        <PlusIcon data-icon="inline-start" />
        Upload HTML
      </Button>
    </PageHeaderActions>
  ) : null;

  if (templatesQuery.isPending) {
    return (
      <div className="flex flex-col gap-4">
        {header}
        <ListPageSkeleton columns={3} kpiCount={0} />
      </div>
    );
  }

  return (
    <div ref={ref} className="flex flex-col gap-4">
      {header}

      <Toolbar
        filters={[]}
        searchValue={search}
        onSearchChange={setSearch}
        searchPlaceholder="Search templates"
        actions={
          <Button type="button" variant="outline" onClick={() => setSearch('')}>
            <RotateCcwIcon data-icon="inline-start" />
            Clear Filters
          </Button>
        }
      />

      <Card>
        <CardContent className="flex flex-col gap-4">
          <ResponsiveRecords
            caption="Email templates"
            narrow={narrow}
            columns={columns}
            rows={filtered}
            empty="No email templates yet. Upload HTML or download a sample after you build a registration form."
            getRowId={(row) => row.id}
            renderActions={
              canManage
                ? (row) => (
                    <RowActions
                      presentation={narrow ? 'buttons' : 'menu'}
                      edit={{ onClick: () => setEditor(row) }}
                      remove={{ onClick: () => void onDelete(row) }}
                    />
                  )
                : undefined
            }
          />
        </CardContent>
      </Card>

      <TemplateEditorDialog
        open={editor != null}
        initial={editor === 'create' || editor == null ? null : editor}
        forms={forms}
        canManage={canManage}
        onOpenChange={(open) => {
          if (!open) setEditor(null);
        }}
        onSaved={async () => {
          setEditor(null);
          await queryClient.invalidateQueries({ queryKey: adminQueryKeys.emailTemplates(orgId) });
        }}
      />

      <SampleDownloadDialog open={sampleOpen} forms={forms} onOpenChange={setSampleOpen} />
    </div>
  );
}

function TemplateEditorDialog({
  open,
  initial,
  forms,
  canManage,
  onOpenChange,
  onSaved,
}: {
  open: boolean;
  initial: EmailTemplate | null;
  forms: { id: string; label: string }[];
  canManage: boolean;
  onOpenChange: (open: boolean) => void;
  onSaved: () => Promise<void>;
}) {
  const auth = useAuth();
  const testToId = useId();
  const fileRef = useRef<HTMLInputElement>(null);
  const sourceRef = useRef<HTMLTextAreaElement>(null);
  const [name, setName] = useState('');
  const [html, setHtml] = useState('');
  const [formId, setFormId] = useState('');
  const [busy, setBusy] = useState(false);
  const [sendingTest, setSendingTest] = useState(false);
  const [previewHtml, setPreviewHtml] = useState<string | null>(null);
  const signedInEmail = auth.status === 'authenticated' ? auth.user.email : '';
  const [testTo, setTestTo] = useState(signedInEmail);

  useEffect(() => {
    if (!open) return;
    setName(initial?.name ?? '');
    setHtml(initial?.html ?? '');
    setFormId('');
    setPreviewHtml(null);
    setTestTo(signedInEmail);
  }, [open, initial, signedInEmail]);

  const formQuery = useQuery({
    queryKey: ['admin', 'contest-form', formId, 'variables'],
    queryFn: ({ signal }) => getContestForm(formId, signal),
    enabled: Boolean(formId) && open,
  });

  const activityKinds = useMemo(
    () =>
      formQuery.data
        ? activityKindsForForm({
            assignmentMode: formQuery.data.assignmentMode,
            quizzes: formQuery.data.quizzes,
            rules: formQuery.data.rules,
            fallbackActivityIds: formQuery.data.fallbackActivityIds,
          })
        : undefined,
    [formQuery.data],
  );
  const groups = useMemo(
    () => variableGroupsForFields(formQuery.data?.fields ?? [], activityKinds),
    [activityKinds, formQuery.data?.fields],
  );
  const variables = extractVariables(html);
  const unknown = variables.filter(
    (key) =>
      !SYSTEM_VARIABLE_KEYS.has(key) &&
      !(formQuery.data?.fields ?? []).some((field) => field.key === key && !field.deleted),
  );

  async function onFile(file: File) {
    const text = await file.text();
    setHtml(text);
    if (!name.trim()) {
      setName(file.name.replace(/\.html?$/i, '') || 'Untitled template');
    }
  }

  async function onTest() {
    const to = testTo.trim();
    if (!to) {
      toast.error('Enter an email address for the test.');
      return;
    }
    if (!html.trim()) {
      toast.error('Add the email HTML before sending a test.');
      return;
    }
    setSendingTest(true);
    try {
      await sendEmailTemplateTest({
        to,
        html,
        subject: name.trim() ? `Test: ${name.trim()}`.slice(0, 160) : 'Template test',
        formId: formId || null,
      });
      toast.success(`Test email sent to ${to}.`);
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'Could not send the test.');
    } finally {
      setSendingTest(false);
    }
  }

  async function onSave() {
    if (!canManage) return;
    setBusy(true);
    try {
      if (initial) {
        await updateEmailTemplate(initial.id, { name, html });
        toast.success('Template saved.');
      } else {
        await createEmailTemplate({ name, html });
        toast.success('Template uploaded.');
      }
      await onSaved();
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'Could not save the template.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="flex max-h-[92vh] flex-col gap-4 overflow-hidden sm:max-w-4xl">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <FileCodeIcon className="size-5" aria-hidden />
            {initial ? 'Edit template' : 'Upload HTML template'}
          </DialogTitle>
          <DialogDescription>
            Keep complete HTML with internal CSS and inline styles. Use {'{{variable}}'} tokens.
          </DialogDescription>
        </DialogHeader>

        <div className="min-h-0 flex-1 space-y-4 overflow-y-auto pr-1">
          <Field>
            <FieldLabel htmlFor="template-name">Name</FieldLabel>
            <Input
              id="template-name"
              value={name}
              maxLength={120}
              disabled={!canManage || busy}
              onChange={(event) => setName(event.target.value)}
            />
          </Field>

          <div className="flex flex-wrap items-end gap-2">
            <Field className="min-w-48 flex-1">
              <FieldLabel>Form for field variables</FieldLabel>
              <Select
                value={formId || '__none__'}
                onValueChange={(value) => setFormId(value === '__none__' ? '' : value)}
              >
                <SelectTrigger aria-label="Registration form for variables">
                  <SelectValue placeholder="Optional" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="__none__">System variables only</SelectItem>
                  {forms.map((form) => (
                    <SelectItem key={form.id} value={form.id}>
                      {form.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Field>
            <VariableInsertMenu
              groups={groups}
              disabled={!canManage || busy}
              onInsert={(token) => {
                const el = sourceRef.current;
                if (!el) {
                  setHtml((current) => `${current}${token}`);
                  return;
                }
                const start = el.selectionStart ?? html.length;
                const end = el.selectionEnd ?? html.length;
                const next = `${html.slice(0, start)}${token}${html.slice(end)}`;
                setHtml(next);
                requestAnimationFrame(() => {
                  const pos = start + token.length;
                  el.focus();
                  el.setSelectionRange(pos, pos);
                });
              }}
            />
            <Button
              type="button"
              variant="outline"
              disabled={!canManage || busy}
              onClick={() => fileRef.current?.click()}
            >
              <UploadIcon data-icon="inline-start" />
              Choose file
            </Button>
            <input
              ref={fileRef}
              type="file"
              accept=".html,text/html"
              className="sr-only"
              onChange={(event) => {
                const file = event.target.files?.[0];
                event.target.value = '';
                if (file) void onFile(file);
              }}
            />
            <Button
              type="button"
              variant="outline"
              onClick={() => {
                if (previewHtml) {
                  setPreviewHtml(null);
                  return;
                }
                const filled = fillTemplatePreview(
                  html,
                  formQuery.data
                    ? {
                        contestName: formQuery.data.contestName,
                        sponsorName: formQuery.data.sponsorName,
                        contestImageFileId: formQuery.data.contestImageFileId,
                        sponsorImageFileId: formQuery.data.sponsorImageFileId,
                        fields: formQuery.data.fields,
                        quizzes: formQuery.data.quizzes,
                      }
                    : undefined,
                );
                if (emailNeedsNewTab(html) || emailNeedsNewTab(filled)) {
                  void openEmailPreviewTab(filled).then((opened) => {
                    if (!opened) toast.error('Allow pop-ups to preview this email.');
                  });
                  setPreviewHtml(null);
                  return;
                }
                void prepareEmailPreviewHtml(filled).then(setPreviewHtml);
              }}
            >
              <EyeIcon data-icon="inline-start" />
              {previewHtml ? 'Hide preview' : 'Preview'}
            </Button>
          </div>

          <Field>
            <FieldLabel htmlFor="template-html">HTML</FieldLabel>
            <textarea
              ref={sourceRef}
              id="template-html"
              value={html}
              disabled={!canManage || busy}
              spellCheck={false}
              className="min-h-56 w-full rounded-lg border border-input bg-background px-3 py-2 font-mono text-xs outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50"
              onChange={(event) => setHtml(event.target.value)}
            />
          </Field>

          {variables.length ? (
            <p className="text-sm text-muted-foreground">
              Variables found:{' '}
              <span className="font-mono text-foreground">
                {variables.map((key) => `{{${key}}}`).join(' ')}
              </span>
              {unknown.length ? (
                <span className="mt-1 block text-warning">
                  Not in the system list
                  {formId ? ' or the selected form' : ''}:{' '}
                  {unknown.map((key) => `{{${key}}}`).join(', ')}. You can still save; the form
                  email will reject unknown tokens when applied.
                </span>
              ) : null}
            </p>
          ) : null}

          {previewHtml ? (
            <iframe
              title="Template preview"
              sandbox=""
              srcDoc={previewHtml}
              className="h-80 w-full rounded-lg border border-border bg-white"
            />
          ) : null}

          <Field>
            <FieldLabel htmlFor={testToId}>Send test to</FieldLabel>
            <div className="flex flex-col gap-2 sm:flex-row">
              <Input
                id={testToId}
                type="email"
                autoComplete="email"
                value={testTo}
                disabled={sendingTest}
                placeholder="name@example.com"
                className="min-w-0 flex-1"
                onChange={(event) => setTestTo(event.target.value)}
              />
              <Button
                type="button"
                variant="outline"
                className="w-full shrink-0 sm:w-auto"
                disabled={sendingTest || busy || !testTo.trim() || !html.trim()}
                onClick={() => void onTest()}
              >
                Send test
              </Button>
            </div>
            <p className="text-sm text-muted-foreground">
              Sends this HTML from the default mailbox with sample values. Choose a form above to
              use that form's contest, sponsor, and activities.
            </p>
          </Field>
        </div>

        <DialogFooter>
          <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button
            type="button"
            disabled={!canManage || busy || !name.trim() || !html.trim()}
            onClick={() => void onSave()}
          >
            {initial ? 'Save' : 'Upload'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function SampleDownloadDialog({
  open,
  forms,
  onOpenChange,
}: {
  open: boolean;
  forms: { id: string; label: string }[];
  onOpenChange: (open: boolean) => void;
}) {
  const [formId, setFormId] = useState('');
  const formQuery = useQuery({
    queryKey: ['admin', 'contest-form', formId, 'sample'],
    queryFn: ({ signal }) => getContestForm(formId, signal),
    enabled: Boolean(formId) && open,
  });

  useEffect(() => {
    if (!open) setFormId('');
  }, [open]);

  function download() {
    if (!formQuery.data) return;
    const html = buildSampleTemplateHtml(
      formQuery.data.fields,
      formQuery.data.contestName || 'Contest',
      activityKindsForForm({
        assignmentMode: formQuery.data.assignmentMode,
        quizzes: formQuery.data.quizzes,
        rules: formQuery.data.rules,
        fallbackActivityIds: formQuery.data.fallbackActivityIds,
      }),
    );
    const blob = new Blob([html], { type: 'text/html;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${(formQuery.data.contestName || 'registration-email')
      .replace(/[^a-z0-9]+/gi, '-')
      .toLowerCase()}-sample.html`;
    a.click();
    URL.revokeObjectURL(url);
    onOpenChange(false);
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Download sample HTML</DialogTitle>
          <DialogDescription>
            Build a registration form first so field variables can be included in the sample.
          </DialogDescription>
        </DialogHeader>
        {forms.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            No registration forms yet.{' '}
            <Link className="font-medium text-foreground underline" to="/participants">
              Create a registration form
            </Link>
            , then come back to download a sample with every variable.
          </p>
        ) : (
          <Field>
            <FieldLabel>Registration form</FieldLabel>
            <Select value={formId || undefined} onValueChange={setFormId}>
              <SelectTrigger aria-label="Registration form">
                <SelectValue placeholder="Choose a form" />
              </SelectTrigger>
              <SelectContent>
                {forms.map((form) => (
                  <SelectItem key={form.id} value={form.id}>
                    {form.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Field>
        )}
        <DialogFooter>
          <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button type="button" disabled={!formId || !formQuery.data} onClick={download}>
            <DownloadIcon data-icon="inline-start" />
            Download
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
