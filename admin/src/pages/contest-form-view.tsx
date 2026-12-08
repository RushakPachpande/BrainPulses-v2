import { useEffect, useId, useMemo, useRef, useState, type ReactNode } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  CalendarDaysIcon,
  ChevronLeftIcon,
  ChevronRightIcon,
  CircleHelpIcon,
  ClipboardListIcon,
  IdCardIcon,
  LinkIcon,
  ListChecksIcon,
  MailIcon,
  PencilIcon,
  PlusIcon,
  RotateCcwIcon,
  ShieldCheckIcon,
  UserPlusIcon,
  UsersIcon,
} from 'lucide-react';
import { toast } from 'sonner';
import { confirmSensitiveDelete, useConfirm } from '@/components/use-confirm';
import {
  emailNeedsNewTab,
  openEmailPreviewTab,
  prepareEmailPreviewHtml,
} from '@/lib/email-preview';
import { ContestFormShareCard } from '@/components/contest-form-share-card';
import { ListPageSkeleton } from '@/components/loading-skeletons';
import { ResponsiveRecords, type RecordColumn } from '@/components/responsive-records';
import { RowActions } from '@/components/row-actions';
import { StatusPill, type PillTone } from '@/components/status-pill';
import { Toolbar } from '@/components/toolbar';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Field, FieldLabel } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { useAuth } from '@/contexts/auth-context';
import { ApiError } from '@/lib/api-client';
import { PageHeaderActions } from '@/contexts/page-header';
import { showStoredEmailImages } from '@/components/email-body-images';
import { useContainerNarrow } from '@/hooks/use-container-narrow';
import { useOrgId } from '@/hooks/use-org-id';
import { canEditForm, canManageUsersOrSettings, canViewKind } from '@/lib/access';
import {
  FIELD_TYPE_LABEL,
  formatIst,
  normalizeFields,
  ruleSentence,
  type ContestFormQuiz,
  type ContestFormRecord,
  type ContestFormRegistrant,
} from '@/lib/contest-form';
import { adminQueryKeys } from '@/lib/query-keys';
import { deleteParticipant } from '@/services';
import {
  getContestForm,
  getContestFormRegistrants,
  previewContestEmail,
  regenerateContestFormLink,
  resendContestEmail,
  sendContestEmailTest,
  updateContestForm,
} from '@/services/contest-forms';
import { listEmailAccounts } from '@/services/email-accounts';
import { FormAddRegistrationDialog } from '@/pages/form-add-registration-dialog';
import { FormRegistrantDialog } from '@/pages/form-registrant-dialog';

function registrantColumns(
  onResend: (person: ContestFormRegistrant) => void,
): RecordColumn<ContestFormRegistrant>[] {
  return [
    {
      key: 'code',
      label: 'Registration ID',
      placement: 'identity',
      identityPrefix: 'ID: ',
      tableClassName: 'tabular-nums',
      render: (person) => <span className="tabular-nums">{person.code}</span>,
    },
    {
      key: 'name',
      label: 'Name',
      placement: 'title',
      render: (person) => <span className="font-medium">{person.name}</span>,
    },
    {
      key: 'email',
      label: 'Email',
      placement: 'primary',
      render: (person) => person.email,
    },
    {
      key: 'mail',
      label: 'Email status',
      placement: 'details',
      render: (person) => {
        const delivery = person.emailDelivery;
        if (!delivery) return <span className="text-muted-foreground">—</span>;
        const tone = delivery.status === 'sent' ? 'ok' : delivery.status === 'failed' ? 'er' : 'gy';
        const label = delivery.status[0]?.toUpperCase() + delivery.status.slice(1);
        return (
          <span className="flex flex-wrap items-center gap-2">
            <StatusPill value={label} tone={tone} />
            {delivery.status === 'failed' ? (
              <Button type="button" size="sm" variant="outline" onClick={() => onResend(person)}>
                Resend
              </Button>
            ) : null}
          </span>
        );
      },
    },
    {
      key: 'registeredAt',
      label: 'Registered',
      placement: 'details',
      render: (person) => formatIst(person.registeredAt),
    },
  ];
}

export function ContestFormViewPage() {
  const { formId = '' } = useParams();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const auth = useAuth();
  const { narrow, ref } = useContainerNarrow();
  const membership = auth.status === 'authenticated' ? auth.membership : null;
  const canDelete = canManageUsersOrSettings(membership);
  const confirm = useConfirm();
  const [linkBusy, setLinkBusy] = useState(false);
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState('10');
  const [addOpen, setAddOpen] = useState(false);
  const [activeRegistrant, setActiveRegistrant] = useState<ContestFormRegistrant | null>(null);
  const [registrantMode, setRegistrantMode] = useState<'view' | 'edit'>('view');
  const { data, isPending } = useQuery({
    queryKey: ['admin', 'contest-form', formId],
    queryFn: ({ signal }) => getContestForm(formId, signal),
    enabled: Boolean(formId),
  });
  const { data: registrants = [], isPending: registrantsPending } = useQuery({
    queryKey: ['admin', 'contest-form-registrants', formId],
    queryFn: ({ signal }) => getContestFormRegistrants(formId, signal),
    enabled: Boolean(formId),
  });

  const filteredRegistrants = useMemo(() => {
    const query = search.trim().toLowerCase();
    if (!query) return registrants;
    return registrants.filter(
      (person) =>
        person.name.toLowerCase().includes(query) ||
        person.email.toLowerCase().includes(query) ||
        person.code.toLowerCase().includes(query),
    );
  }, [registrants, search]);

  async function onDeleteRegistration(person: ContestFormRegistrant) {
    if (!canDelete) return;
    const password = await confirmSensitiveDelete(confirm, {
      title: `Delete ${person.name}'s registration?`,
      description: 'Permanently removes this participant. This cannot be undone.',
      details: [
        'Their registrations, attempts, scores, and reports are deleted.',
        'They are removed from every quiz, assessment, and contest form they are on.',
        'The live registration link can sign them up again as a new Registration ID.',
      ],
      confirmLabel: 'Delete registration',
    });
    if (!password) return;
    try {
      await deleteParticipant(person.participantId, password);
      toast.success('Registration deleted.');
      await queryClient.invalidateQueries({
        queryKey: ['admin', 'contest-form-registrants', formId],
      });
      await queryClient.invalidateQueries({ queryKey: ['admin', 'contest-form', formId] });
      await queryClient.invalidateQueries({ queryKey: ['admin', 'contest-forms'] });
      if (activeRegistrant?.id === person.id) setActiveRegistrant(null);
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'Could not delete registration.');
    }
  }

  const size = Number(pageSize);
  const pageCount = Math.max(1, Math.ceil(filteredRegistrants.length / size));
  const currentPage = Math.min(page, pageCount);
  const start = (currentPage - 1) * size;
  const pageRows = filteredRegistrants.slice(start, start + size);
  const end =
    filteredRegistrants.length === 0 ? 0 : Math.min(start + size, filteredRegistrants.length);

  if (isPending || !data) return <ListPageSkeleton />;

  async function refresh() {
    await queryClient.invalidateQueries({ queryKey: ['admin', 'contest-form', formId] });
    await queryClient.invalidateQueries({ queryKey: ['admin', 'contest-forms'] });
  }

  async function onLinkActive(linkActive: boolean) {
    setLinkBusy(true);
    try {
      await updateContestForm(formId, { mode: 'save', linkActive });
      await refresh();
      toast.success(linkActive ? 'Link turned on.' : 'Link turned off.');
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'Could not change the link.');
    } finally {
      setLinkBusy(false);
    }
  }

  async function onRegenerate() {
    const ok = await confirm({
      title: 'Create a new link?',
      description:
        'The old link stops working at once. People who already registered are not affected.',
      confirmLabel: 'Regenerate link',
    });
    if (!ok) return;
    setLinkBusy(true);
    try {
      await regenerateContestFormLink(formId);
      await refresh();
      toast.success('New link created. The old link no longer works.');
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'Could not create a new link.');
    } finally {
      setLinkBusy(false);
    }
  }

  const byRules = data.assignmentMode === 'rules';
  const seeQuiz = canViewKind(membership, 'quiz');
  const seeAssessment = canViewKind(membership, 'assessment');
  const names = new Map(
    data.quizzes
      .filter((quiz) => (quiz.kind === 'assessment' ? seeAssessment : seeQuiz))
      .map((quiz) => [quiz.id, quiz]),
  );
  const quizzes = data.quizzes.filter((item) => item.kind !== 'assessment');
  const assessments = data.quizzes.filter((item) => item.kind === 'assessment');
  const canEditThis = canEditForm(membership, {
    quizCount: quizzes.length,
    assessmentCount: assessments.length,
  });
  const visibleFields = normalizeFields(data.fields).filter((field) => !field.deleted);
  const shown = [
    data.showContestImage ? 'Contest image' : null,
    data.showSponsorName ? 'Sponsor name' : null,
    data.showRegistrationCloses ? 'Registration closes' : null,
    data.showSeatsLeft ? 'Seats left' : null,
  ].filter((item): item is string => Boolean(item));

  return (
    <div className="flex flex-col gap-4">
      <PageHeaderActions>
        {canEditThis && data.status === 'saved' ? (
          <Button type="button" onClick={() => setAddOpen(true)}>
            <UserPlusIcon data-icon="inline-start" />
            Add registration
          </Button>
        ) : null}
        {canEditThis ? (
          <Button
            type="button"
            variant="outline"
            onClick={() => navigate(`/participants/forms/${data.id}/edit?step=2`)}
          >
            <PlusIcon />
            Assign activity
          </Button>
        ) : null}
        {canEditThis ? (
          <Button
            type="button"
            variant="outline"
            onClick={() => navigate(`/participants/forms/${data.id}/edit`)}
          >
            <PencilIcon />
            Edit form
          </Button>
        ) : null}
      </PageHeaderActions>

      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div className="min-w-0">
          <Link
            to="/participants"
            className="inline-flex items-center gap-1 text-sm font-medium text-primary"
          >
            <ChevronLeftIcon className="size-4" aria-hidden />
            Registration Forms
          </Link>
          <h2 className="mt-2 text-2xl font-semibold tracking-tight">
            {data.contestName || 'Registration form'}
          </h2>
          <p className="mt-1 text-sm text-muted-foreground">
            {data.sponsorName || 'No sponsor'} · {data.registrationCount} registered ·{' '}
            {data.status === 'saved' ? 'Published' : 'Draft'}
          </p>
        </div>
        <StatusPill
          value={data.linkActive ? 'Link active' : 'Link turned off'}
          tone={data.linkActive ? 'ok' : 'er'}
        />
      </div>

      {data.slug ? (
        <ContestFormShareCard
          slug={data.slug}
          linkActive={data.linkActive}
          contestName={data.contestName}
          canMutate={canEditThis && data.status === 'saved'}
          busy={linkBusy}
          onLinkActive={(active) => void onLinkActive(active)}
          onRegenerate={() => void onRegenerate()}
        />
      ) : (
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <LinkIcon className="size-4 text-muted-foreground" aria-hidden />
              Registration link
            </CardTitle>
            <CardDescription>This form is a draft. Publish it to get its link.</CardDescription>
          </CardHeader>
        </Card>
      )}

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <SectionCard
          icon={ClipboardListIcon}
          title="Activities"
          description={
            seeQuiz && seeAssessment
              ? 'Quizzes and assessments people receive through this form.'
              : seeQuiz
                ? 'Quizzes people receive through this form.'
                : seeAssessment
                  ? 'Assessments people receive through this form.'
                  : 'Form settings and who registered.'
          }
        >
          {byRules ? (
            <div className="flex flex-col gap-2 text-sm">
              <p className="text-muted-foreground">
                Given by answers. A person gets everything from every rule they match.
              </p>
              {data.rules.map((rule, index) => (
                <p key={rule.id} className="rounded-lg bg-muted px-3 py-2">
                  <span className="font-semibold">Rule {index + 1}: </span>
                  {ruleSentence(
                    {
                      ...rule,
                      activityIds: rule.activityIds.filter((id) => names.has(id)),
                    },
                    visibleFields,
                    names,
                  )}
                </p>
              ))}
              <p className="rounded-lg bg-muted px-3 py-2">
                <span className="text-muted-foreground">If no rule matches → </span>
                {data.fallbackActivityIds
                  .filter((id) => names.has(id))
                  .map((id) => names.get(id)?.name ?? 'Removed activity')
                  .join(', ') || 'nothing (they can still log in)'}
              </p>
            </div>
          ) : null}
          {seeQuiz ? <ActivityGroup title="Quizzes" items={quizzes} /> : null}
          {seeAssessment ? <ActivityGroup title="Assessments" items={assessments} /> : null}
        </SectionCard>

        <SectionCard
          icon={CalendarDaysIcon}
          title="Registration window"
          description="When people can register, and how many seats are available."
        >
          <Fact
            icon={CalendarDaysIcon}
            label="Opens"
            value={data.opensAt ? formatIst(data.opensAt) : '—'}
          />
          <Fact
            icon={CalendarDaysIcon}
            label="Closes"
            value={data.closesAt ? formatIst(data.closesAt) : '—'}
          />
          <Fact
            icon={UsersIcon}
            label="Seats"
            value={
              data.seats == null ? 'Unlimited' : `${data.registrationCount} of ${data.seats} taken`
            }
          />
        </SectionCard>

        <SectionCard
          icon={ShieldCheckIcon}
          title="Who can register"
          description="Who the link accepts."
        >
          <Fact icon={LinkIcon} label="Access" value="Anyone with the link" />
          <Fact
            icon={ShieldCheckIcon}
            label="Email domains"
            value={
              data.domainRestriction
                ? data.allowedDomains.map((domain) => `@${domain}`).join(', ')
                : 'Any domain'
            }
          />
          {data.domainRestriction ? (
            <Fact icon={ShieldCheckIcon} label="Message" value={data.domainMessage} />
          ) : null}
        </SectionCard>

        <SectionCard
          icon={IdCardIcon}
          title="Registration ID"
          description="How a returning person is matched to an existing ID."
        >
          <Fact icon={IdCardIcon} label="Format" value="BP + 8 digits" />
          <Fact
            icon={IdCardIcon}
            label="Returning participants"
            value={data.keepExistingId ? 'Keep existing ID' : 'Always a new ID'}
          />
          <Fact
            icon={IdCardIcon}
            label="Matched on"
            value={
              data.matchRule === 'name_and_contact'
                ? 'First name and (email or mobile)'
                : 'Email or mobile'
            }
          />
        </SectionCard>
      </div>

      <RegistrationEmailSummary form={data} />

      <SectionCard
        icon={ListChecksIcon}
        title="What participants see"
        description="Header and fields on the public form."
      >
        <p className="text-sm">{data.welcomeMessage || 'No welcome message.'}</p>
        <div className="mt-3 flex flex-wrap gap-2">
          {shown.length === 0 ? (
            <Badge variant="outline">Contest name only</Badge>
          ) : (
            shown.map((item) => (
              <Badge key={item} variant="secondary">
                {item}
              </Badge>
            ))
          )}
        </div>
        <ul className="mt-4 divide-y divide-border rounded-lg border border-border">
          {visibleFields.map((field) => (
            <li
              key={field.id}
              className="flex flex-col gap-2 px-3 py-3 sm:flex-row sm:items-center sm:justify-between"
            >
              <div className="min-w-0">
                <p className="font-medium">{field.label}</p>
                {field.options?.length ? (
                  <p className="mt-1 text-sm text-muted-foreground">
                    {field.options.map((option) => option.label).join(', ')}
                  </p>
                ) : null}
              </div>
              <div className="flex flex-wrap gap-2">
                <Badge variant="outline">{FIELD_TYPE_LABEL[field.type] ?? field.type}</Badge>
                <StatusPill
                  value={field.required ? 'Required' : 'Optional'}
                  tone={field.required ? 'ok' : 'gy'}
                />
              </div>
            </li>
          ))}
        </ul>
      </SectionCard>

      <div ref={ref} className="flex flex-col gap-4">
        <Toolbar
          filters={[]}
          searchPlaceholder="Search by name, email, or registration ID..."
          searchValue={search}
          onSearchChange={(value) => {
            setSearch(value);
            setPage(1);
          }}
          actions={
            <Button
              type="button"
              variant="outline"
              onClick={() => {
                setSearch('');
                setPage(1);
              }}
              className="w-full sm:w-auto"
            >
              <RotateCcwIcon data-icon="inline-start" />
              Clear Filters
            </Button>
          }
        />
        <Card>
          <CardHeader>
            <CardTitle>
              {filteredRegistrants.length}{' '}
              {filteredRegistrants.length === 1 ? 'participant' : 'participants'}
            </CardTitle>
            <CardDescription>People who registered through this form.</CardDescription>
          </CardHeader>
          <CardContent className="flex flex-col gap-4">
            {registrantsPending ? (
              <p className="text-sm text-muted-foreground">Loading participants…</p>
            ) : (
              <>
                <ResponsiveRecords
                  caption="Registered participants"
                  rows={pageRows}
                  getRowId={(person) => person.id}
                  columns={registrantColumns((person) => {
                    void resendContestEmail(formId, person.id)
                      .then(async () => {
                        toast.success('Email queued.');
                        await queryClient.invalidateQueries({
                          queryKey: ['admin', 'contest-form-registrants', formId],
                        });
                      })
                      .catch((err: unknown) => {
                        toast.error(err instanceof ApiError ? err.message : 'Could not resend.');
                      });
                  })}
                  narrow={narrow}
                  empty="No one has registered through this form yet."
                  onRowOpen={(person) => {
                    setRegistrantMode('view');
                    setActiveRegistrant(person);
                  }}
                  renderActions={(person) => (
                    <RowActions
                      presentation={narrow ? 'buttons' : 'menu'}
                      view={{
                        onClick: () => {
                          setRegistrantMode('view');
                          setActiveRegistrant(person);
                        },
                      }}
                      edit={
                        canEditThis
                          ? {
                              onClick: () => {
                                setRegistrantMode('edit');
                                setActiveRegistrant(person);
                              },
                            }
                          : undefined
                      }
                      removeRegistration={
                        canDelete
                          ? {
                              onClick: () => {
                                void onDeleteRegistration(person);
                              },
                            }
                          : undefined
                      }
                    />
                  )}
                />
                <div className="flex flex-col gap-3 border-t pt-4 sm:flex-row sm:items-center sm:justify-between">
                  <p className="text-sm text-muted-foreground">
                    Showing {filteredRegistrants.length === 0 ? 0 : start + 1} to {end} of{' '}
                    {filteredRegistrants.length} participants
                  </p>
                  <div className="list-pager flex flex-nowrap items-center justify-between gap-2 sm:justify-end">
                    <div className="flex min-w-0 items-center gap-2">
                      <span className="whitespace-nowrap text-xs text-muted-foreground sm:text-sm">
                        Rows per page
                      </span>
                      <Select
                        value={pageSize}
                        onValueChange={(value) => {
                          setPageSize(value);
                          setPage(1);
                        }}
                      >
                        <SelectTrigger aria-label="Rows per page" className="w-16 shrink-0 sm:w-20">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectGroup>
                            {['10', '20', '50'].map((value) => (
                              <SelectItem key={value} value={value}>
                                {value}
                              </SelectItem>
                            ))}
                          </SelectGroup>
                        </SelectContent>
                      </Select>
                    </div>
                    <div className="flex items-center gap-1">
                      <Button
                        type="button"
                        variant="outline"
                        size="icon"
                        aria-label="Previous page"
                        disabled={currentPage <= 1}
                        onClick={() => setPage((current) => Math.max(1, current - 1))}
                      >
                        <ChevronLeftIcon />
                      </Button>
                      <Button type="button" variant="default" size="icon" aria-current="page">
                        {currentPage}
                      </Button>
                      <Button
                        type="button"
                        variant="outline"
                        size="icon"
                        aria-label="Next page"
                        disabled={currentPage >= pageCount}
                        onClick={() => setPage((current) => Math.min(pageCount, current + 1))}
                      >
                        <ChevronRightIcon />
                      </Button>
                    </div>
                  </div>
                </div>
              </>
            )}
          </CardContent>
        </Card>
      </div>

      {addOpen ? <FormAddRegistrationDialog form={data} onOpenChange={setAddOpen} /> : null}
      {activeRegistrant ? (
        <FormRegistrantDialog
          formId={formId}
          registrant={activeRegistrant}
          mode={registrantMode}
          onOpenChange={(open) => {
            if (!open) setActiveRegistrant(null);
          }}
          onEdit={
            canEditThis
              ? () => {
                  setRegistrantMode('edit');
                }
              : undefined
          }
        />
      ) : null}
    </div>
  );
}

function RegistrationEmailSummary({ form }: { form: ContestFormRecord }) {
  const auth = useAuth();
  const orgId = useOrgId();
  const testToId = useId();
  const [preview, setPreview] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [testTo, setTestTo] = useState(() =>
    auth.status === 'authenticated' ? auth.user.email : '',
  );
  const previewRef = useRef<HTMLDivElement>(null);
  const accounts = useQuery({
    queryKey: adminQueryKeys.emailAccounts(orgId),
    queryFn: ({ signal }) => listEmailAccounts(signal),
    enabled: Boolean(orgId),
  });
  const account = accounts.data?.find((item) => item.id === form.emailAccountId);
  const ruleEmails = form.rules.filter((rule) => rule.email?.enabled).length;
  const copy = {
    subject: form.emailSubject ?? '',
    body: form.emailBody ?? '',
    accountId: form.emailAccountId,
  };

  useEffect(() => {
    if (previewRef.current) showStoredEmailImages(previewRef.current);
  }, [preview]);

  async function onPreview() {
    setBusy(true);
    try {
      const rendered = await previewContestEmail(form.id, copy);
      const prepared = await prepareEmailPreviewHtml(rendered.html);
      if (emailNeedsNewTab(rendered.html)) {
        const opened = await openEmailPreviewTab(prepared);
        if (!opened) toast.error('Allow pop-ups to preview this email.');
        setPreview(null);
      } else {
        setPreview(prepared);
      }
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'Could not preview the email.');
    } finally {
      setBusy(false);
    }
  }

  async function onTest() {
    const to = testTo.trim();
    if (!to) {
      toast.error('Enter an email address for the test.');
      return;
    }
    setBusy(true);
    try {
      await sendContestEmailTest(form.id, { ...copy, to });
      toast.success(`Test email sent to ${to}.`);
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'Could not send the test.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <SectionCard
      icon={MailIcon}
      title="Registration email"
      description="The message people receive after they register."
    >
      <Fact
        icon={MailIcon}
        label="Send registration email"
        value={form.emailEnabled ? 'On' : 'Off'}
      />
      <Fact
        icon={MailIcon}
        label="Sent with"
        value={
          account
            ? `${account.name}${account.connectedAddress ? ` · ${account.connectedAddress}` : ''}`
            : 'Default account'
        }
      />
      <Fact icon={MailIcon} label="Subject" value={form.emailSubject || '—'} />
      <Fact
        icon={MailIcon}
        label="Rule emails"
        value={
          ruleEmails === 0
            ? 'None — every match uses this email'
            : `${ruleEmails} ${ruleEmails === 1 ? 'rule sends' : 'rules send'} its own email`
        }
      />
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
          Preview email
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
    </SectionCard>
  );
}

function availabilityTone(value: string): PillTone {
  if (value === 'Active') return 'ok';
  if (value === 'Ended') return 'gy';
  return 'wn';
}

function ActivityGroup({ title, items }: { title: string; items: ContestFormQuiz[] }) {
  return (
    <div className="flex flex-col gap-2">
      <h3 className="text-sm font-medium text-muted-foreground">{title}</h3>
      {items.length === 0 ? (
        <p className="rounded-lg border border-dashed border-border px-3 py-3 text-sm text-muted-foreground">
          None assigned.
        </p>
      ) : (
        <ul className="flex flex-col gap-2">
          {items.map((item) => (
            <li key={item.id} className="rounded-lg border border-border px-3 py-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="font-medium">{item.name}</p>
                <StatusPill value={item.availability} tone={availabilityTone(item.availability)} />
              </div>
              <p className="mt-1 text-sm text-muted-foreground">
                {item.startsAt ? formatIst(item.startsAt) : 'No start'}
                {' – '}
                {item.endsAt ? formatIst(item.endsAt) : 'No end'}
              </p>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function SectionCard({
  icon: Icon,
  title,
  description,
  children,
}: {
  icon: typeof CircleHelpIcon;
  title: string;
  description: string;
  children: ReactNode;
}) {
  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <Icon className="size-4 text-muted-foreground" aria-hidden />
          {title}
        </CardTitle>
        <CardDescription>{description}</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-3">{children}</CardContent>
    </Card>
  );
}

function Fact({
  icon: Icon,
  label,
  value,
}: {
  icon: typeof CircleHelpIcon;
  label: string;
  value: string;
}) {
  return (
    <div className="flex items-start gap-3">
      <Icon className="mt-0.5 size-4 shrink-0 text-muted-foreground" aria-hidden />
      <div className="min-w-0">
        <p className="text-sm text-muted-foreground">{label}</p>
        <p className="font-medium wrap-break-word">{value}</p>
      </div>
    </div>
  );
}
