import { useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router';
import { useQuery } from '@tanstack/react-query';
import { toast } from 'sonner';
import { ChevronLeftIcon, ChevronRightIcon, DownloadIcon, RotateCcwIcon } from 'lucide-react';
import { DownloadReportHint } from '@/components/download-report-hint';
import { ListPageSkeleton } from '@/components/loading-skeletons';
import { RecordSortSelect } from '@/components/record-sort-select';
import { ResponsiveRecords, type RecordColumn } from '@/components/responsive-records';
import { StatusPill } from '@/components/status-pill';
import { Toolbar, type ToolbarFilter } from '@/components/toolbar';
import { useConfirm } from '@/components/use-confirm';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { useAuth } from '@/contexts/auth-context';
import { PageHeaderActions } from '@/contexts/page-header';
import { useContainerNarrow } from '@/hooks/use-container-narrow';
import { useOrgId } from '@/hooks/use-org-id';
import { canEditKind, canFullKind } from '@/lib/access';
import { adminQueryKeys } from '@/lib/query-keys';
import {
  downloadAssessmentReport,
  getAssessmentReport,
  importAssessmentMarks,
  publishRoundResults,
  unpublishRoundResults,
  type AssessmentReportRow,
  type AssessmentRoundOption,
} from '@/services/assessment-reports';
import { AssessmentReportSheet } from '@/pages/assessment-report-sheet';
import { ImportMarksButton, QuizReportDownloadDialog } from '@/pages/quiz-report-download';
import {
  attemptsLabel,
  attemptStatusLabel,
  columnStorageKey,
  formatDuration,
  formatMarks,
  formatReportDate,
  negativeLabel,
  percentClass,
} from '@/pages/quiz-report-format';

function Dash() {
  return <span className="text-muted-foreground">—</span>;
}

const COLUMNS = [
  { key: 'code', label: 'Registration ID' },
  { key: 'name', label: 'Participant Name' },
  { key: 'email', label: 'Email' },
  { key: 'phone', label: 'Phone' },
  { key: 'assessment', label: 'Assessment' },
  { key: 'round', label: 'Round' },
  { key: 'attemptsUsed', label: 'Attempts used' },
  { key: 'score', label: 'Marks scored' },
  { key: 'maxScore', label: 'Total marks' },
  { key: 'percent', label: '%' },
  { key: 'result', label: 'Result' },
  { key: 'correct', label: 'No. of correct answers' },
  { key: 'questionCount', label: 'Total no. of questions' },
  { key: 'skipped', label: 'No. of skipped questions' },
  { key: 'negative', label: 'Negative marks' },
  { key: 'timeTaken', label: 'Time taken' },
  { key: 'submitted', label: 'Submitted' },
  { key: 'autoSubmitted', label: 'Auto-submitted' },
  { key: 'attemptStatus', label: 'Attempt status' },
] as const;

type ColumnKey = (typeof COLUMNS)[number]['key'];
const HIDDEN = new Set<ColumnKey>([
  'email',
  'phone',
  'attemptsUsed',
  'maxScore',
  'correct',
  'questionCount',
  'skipped',
  'negative',
]);
const NUMERIC = new Set<ColumnKey>([
  'score',
  'maxScore',
  'percent',
  'correct',
  'questionCount',
  'skipped',
  'negative',
]);

const REASON = {
  timer: 'Timer ran out',
  quiz_ended: 'Assessment ended',
  quiz_deactivated: 'Assessment deactivated',
} as const;

function defaultColumns(): ColumnKey[] {
  return COLUMNS.map((column) => column.key).filter((key) => !HIDDEN.has(key));
}

function assessmentColumnKey(userId: string) {
  return columnStorageKey(`assessment:v3:${userId}`);
}

function readColumns(userId: string): ColumnKey[] {
  try {
    const raw = sessionStorage.getItem(assessmentColumnKey(userId));
    if (!raw) return defaultColumns();
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return defaultColumns();
    const allowed = new Set(COLUMNS.map((column) => column.key));
    const keys = parsed.filter((key): key is ColumnKey => allowed.has(key as ColumnKey));
    return keys.length > 0 ? keys : defaultColumns();
  } catch {
    return defaultColumns();
  }
}

function writeColumns(userId: string, columns: ColumnKey[]) {
  try {
    sessionStorage.setItem(assessmentColumnKey(userId), JSON.stringify(columns));
  } catch {
    /* Storage can be disabled by browser policy. */
  }
}

export function AssessmentReportsPage() {
  const auth = useAuth();
  const confirm = useConfirm();
  const orgId = useOrgId();
  const userId = auth.status === 'authenticated' ? auth.user.id : '';
  const membership = auth.status === 'authenticated' ? auth.membership : null;
  const canPublish = canFullKind(membership, 'assessment');
  const canImport = canEditKind(membership, 'assessment');
  const { narrow, ref } = useContainerNarrow();
  const [searchParams, setSearchParams] = useSearchParams();
  const [search, setSearch] = useState('');
  const [activityIds, setActivityIds] = useState<string[]>(() => {
    const initial = searchParams.get('activityId');
    return initial ? [initial] : [];
  });
  const [roundIds, setRoundIds] = useState<string[]>(() => {
    const initial = searchParams.get('roundId');
    return initial ? [initial] : [];
  });
  const [activityStatuses, setActivityStatuses] = useState<string[]>([]);
  const [attemptStatuses, setAttemptStatuses] = useState<string[]>([]);
  const [autoSubmitted, setAutoSubmitted] = useState<string[]>([]);
  const [sortKey, setSortKey] = useState<ColumnKey | null>(null);
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('desc');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState('10');
  const [columns, setColumns] = useState<ColumnKey[]>(defaultColumns);
  const [openRow, setOpenRow] = useState<AssessmentReportRow | null>(null);
  const [downloadOpen, setDownloadOpen] = useState(false);
  const [publishing, setPublishing] = useState(false);
  const [unpublishing, setUnpublishing] = useState(false);

  useEffect(() => {
    if (userId) setColumns(readColumns(userId));
  }, [userId]);

  const query = useMemo(() => {
    const params = new URLSearchParams();
    if (search.trim()) params.set('q', search.trim());
    for (const id of activityIds) params.append('activityId', id);
    for (const id of roundIds) params.append('roundId', id);
    for (const status of activityStatuses) params.append('activityStatus', status);
    for (const status of attemptStatuses) params.append('attemptStatus', status);
    for (const value of autoSubmitted) params.append('autoSubmitted', value);
    if (sortKey) {
      params.set('sort', sortKey);
      params.set('dir', sortDir);
    }
    params.set('page', String(page));
    params.set('pageSize', pageSize);
    return params.toString();
  }, [
    activityIds,
    activityStatuses,
    attemptStatuses,
    autoSubmitted,
    page,
    pageSize,
    roundIds,
    search,
    sortDir,
    sortKey,
  ]);

  const { data, isPending, isError, refetch } = useQuery({
    queryKey: adminQueryKeys.assessmentReports(orgId, query),
    queryFn: ({ signal }) => getAssessmentReport(query, signal),
    enabled: Boolean(orgId),
  });

  const assessmentChoices = useMemo(() => {
    return (data?.options.assessments ?? []).filter((item) =>
      activityStatuses.length === 0 ? true : activityStatuses.includes(item.activityStatus),
    );
  }, [activityStatuses, data?.options.assessments]);

  const roundChoices = useMemo(() => {
    return (data?.options.rounds ?? []).filter((round) =>
      activityIds.length === 0 ? true : activityIds.includes(round.activityId),
    );
  }, [activityIds, data?.options.rounds]);

  const selectedAssessment =
    activityIds.length === 1
      ? (assessmentChoices.find((item) => item.id === activityIds[0]) ?? null)
      : null;
  const selectedRound =
    roundIds.length === 1 ? (roundChoices.find((round) => round.id === roundIds[0]) ?? null) : null;
  const statusBlocksProgress =
    activityStatuses.length > 0 &&
    activityStatuses.every((status) => status === 'expired' || status === 'inactive');
  const inProgressAllowed =
    !statusBlocksProgress &&
    (selectedAssessment == null || selectedAssessment.activityStatus === 'active');

  useEffect(() => {
    if (!data) return;
    const valid = new Set(assessmentChoices.map((item) => item.id));
    setActivityIds((current) => {
      const next = current.filter((id) => valid.has(id));
      return next.length === current.length ? current : next;
    });
  }, [assessmentChoices, data]);

  useEffect(() => {
    if (!data) return;
    const valid = new Set(roundChoices.map((round) => round.id));
    setRoundIds((current) => {
      const next = current.filter((id) => valid.has(id));
      return next.length === current.length ? current : next;
    });
  }, [data, roundChoices]);

  useEffect(() => {
    if (attemptStatuses.includes('in_progress') && !inProgressAllowed) {
      setAttemptStatuses((current) => current.filter((status) => status !== 'in_progress'));
      setPage(1);
    }
  }, [attemptStatuses, inProgressAllowed]);

  function chooseAssessments(ids: string[]) {
    setActivityIds(ids);
    setPage(1);
    const next = new URLSearchParams(searchParams);
    next.delete('activityId');
    if (ids.length === 1) next.set('activityId', ids[0] ?? '');
    setSearchParams(next, { replace: true });
  }

  function chooseRounds(ids: string[]) {
    setRoundIds(ids);
    setPage(1);
    const next = new URLSearchParams(searchParams);
    next.delete('roundId');
    if (ids.length === 1) next.set('roundId', ids[0] ?? '');
    setSearchParams(next, { replace: true });
  }

  function clearFilters() {
    setSearch('');
    setActivityIds([]);
    setRoundIds([]);
    setActivityStatuses([]);
    setAttemptStatuses([]);
    setAutoSubmitted([]);
    const columnsDefault = defaultColumns();
    setColumns(columnsDefault);
    if (userId) writeColumns(userId, columnsDefault);
    setPage(1);
    setSearchParams({}, { replace: true });
  }

  function toggleSort(key: string) {
    setPage(1);
    const column = key as ColumnKey;
    if (sortKey !== column) {
      setSortKey(column);
      setSortDir('asc');
      return;
    }
    if (sortDir === 'asc') {
      setSortDir('desc');
      return;
    }
    setSortKey(null);
    setSortDir('desc');
  }

  function toggleColumn(key: ColumnKey, checked: boolean) {
    setColumns((current) => {
      const next = checked
        ? COLUMNS.map((column) => column.key).filter(
            (column) => current.includes(column) || column === key,
          )
        : current.filter((column) => column !== key);
      const stored = next.length > 0 ? next : current;
      if (userId) writeColumns(userId, stored);
      return stored;
    });
  }

  const filters: ToolbarFilter[] = [
    {
      name: 'Assessment',
      values: activityIds.filter((id) => assessmentChoices.some((item) => item.id === id)),
      onValuesChange: chooseAssessments,
      options: assessmentChoices.map((item) => ({ value: item.id, label: item.name })),
    },
    {
      name: 'Round',
      values: roundIds.filter((id) => roundChoices.some((round) => round.id === id)),
      onValuesChange: chooseRounds,
      options: roundChoices.map((round) => ({
        value: round.id,
        label: activityIds.length === 1 ? round.name : `${round.assessmentName} · ${round.name}`,
      })),
    },
    {
      name: 'Assessment status',
      values: activityStatuses,
      onValuesChange: (values) => {
        setActivityStatuses(values);
        setPage(1);
      },
      options: [
        { value: 'active', label: 'Active' },
        { value: 'expired', label: 'Expired' },
        { value: 'inactive', label: 'Inactive' },
      ],
    },
    {
      name: 'Attempt status',
      values: attemptStatuses.filter((status) => status !== 'in_progress' || inProgressAllowed),
      onValuesChange: (values) => {
        setAttemptStatuses(values);
        setPage(1);
      },
      options: [
        { value: 'completed', label: 'Completed' },
        ...(inProgressAllowed ? [{ value: 'in_progress', label: 'In progress' }] : []),
        { value: 'not_started', label: 'Not started' },
      ],
    },
    {
      name: 'Auto-submitted',
      values: autoSubmitted,
      onValuesChange: (values) => {
        setAutoSubmitted(values);
        setPage(1);
      },
      options: [
        { value: 'yes', label: 'Yes' },
        { value: 'no', label: 'No' },
      ],
    },
  ];

  const recordColumns: RecordColumn<AssessmentReportRow>[] = COLUMNS.filter((column) =>
    columns.includes(column.key),
  ).map((column) => ({
    key: column.key,
    label: column.label,
    placement:
      column.key === 'name'
        ? 'title'
        : column.key === 'code' || column.key === 'round'
          ? 'identity'
          : 'details',
    identityPrefix:
      column.key === 'code' ? 'Registration ID: ' : column.key === 'round' ? 'Round: ' : undefined,
    tableClassName: NUMERIC.has(column.key) ? 'text-right tabular-nums' : undefined,
    headClassName: NUMERIC.has(column.key) ? 'text-right' : undefined,
    render: (row) => renderCell(column.key, row),
  }));

  const summary = data?.summary;
  const metrics = [
    ['Registered', summary ? String(summary.registered) : '—', 'Student rounds in view'],
    ['Completed', summary ? String(summary.completed) : '—', 'Submitted at least once'],
    ['Not started', summary ? String(summary.notStarted) : '—', 'Never started this round'],
    [
      'Average score',
      summary?.averageScore == null ? '—' : `${summary.averageScore}%`,
      'Best attempts, completed only',
    ],
    ['Pass rate', summary?.passRate == null ? '—' : `${summary.passRate}%`, 'Of completed rows'],
  ] as const;

  const total = data?.page.total ?? 0;
  const currentPage = data?.page.page ?? page;
  const size = data?.page.pageSize ?? Number(pageSize);
  const start = total === 0 ? 0 : (currentPage - 1) * size + 1;
  const end = Math.min(currentPage * size, total);
  const pageCount = data?.page.pageCount ?? 1;
  const noRegistrations = Boolean(data && data.options.assessments.length === 0);
  const pendingWithheld = (selectedRound?.withheldCount ?? 0) > 0;
  const holdsScores =
    selectedRound?.scoreRelease === 'after_publish' &&
    (!selectedRound.resultsPublishedAt || pendingWithheld);
  /** Legacy after_submit rows may still be withheld from the old manual-text hold. */
  const legacyHeld =
    (selectedRound?.withheldCount ?? 0) > 0 && selectedRound?.scoreRelease === 'after_submit';
  const showPublish = Boolean(
    selectedRound && (selectedRound.scoreRelease === 'after_publish' || legacyHeld),
  );
  const canPublishNow = Boolean(
    selectedRound &&
    canPublish &&
    (legacyHeld ||
      (selectedRound.scoreRelease === 'after_publish' &&
        (!selectedRound.resultsPublishedAt || pendingWithheld))),
  );
  const canUnpublishNow = Boolean(
    selectedRound &&
    canPublish &&
    selectedRound.scoreRelease === 'after_publish' &&
    selectedRound.resultsPublishedAt,
  );

  function roundNeedsPublish(round: AssessmentRoundOption) {
    return (
      round.scoreRelease === 'after_publish' &&
      (!round.resultsPublishedAt || round.withheldCount > 0)
    );
  }

  const releasePool =
    roundIds.length === 0
      ? roundChoices
      : roundChoices.filter((round) => roundIds.includes(round.id));
  /** Every after_publish round in scope — includes fully published ones so Unpublish stays available. */
  const releaseRounds = releasePool.filter((round) => round.scoreRelease === 'after_publish');
  const showReleaseCard = releaseRounds.length > 0;

  async function onPublish(round: AssessmentRoundOption) {
    if (!canPublish) return;
    const releasingNew = Boolean(round.resultsPublishedAt) && round.withheldCount > 0;
    const ok = await confirm({
      title: `Publish results for ${round.name}?`,
      description: releasingNew
        ? `Publish ${round.withheldCount} new attempt${round.withheldCount === 1 ? '' : 's'} submitted since the last publish. Students with those attempts will see their scores.`
        : 'Every student who has submitted this round will be able to see their score and result. You can unpublish later to hide them again.',
      confirmLabel: 'Publish results',
    });
    if (ok !== true) return;
    setPublishing(true);
    try {
      await publishRoundResults(round.id);
      toast.success('Results published');
      await refetch();
    } catch {
      toast.error("Couldn't publish results. Try again.");
    } finally {
      setPublishing(false);
    }
  }

  async function onUnpublish(round: AssessmentRoundOption) {
    if (!canPublish) return;
    const ok = await confirm({
      title: `Unpublish results for ${round.name}?`,
      description:
        'All published scores for this round will be hidden from students until you publish again. This applies to everyone.',
      confirmLabel: 'Unpublish results',
      destructive: true,
    });
    if (ok !== true) return;
    setUnpublishing(true);
    try {
      await unpublishRoundResults(round.id);
      toast.success('Results unpublished');
      await refetch();
    } catch {
      toast.error("Couldn't unpublish results. Try again.");
    } finally {
      setUnpublishing(false);
    }
  }

  const visible = COLUMNS.filter((column) => columns.includes(column.key)).map(
    (column) => column.key,
  );
  const canDownload = Boolean(data) && !isError && activityIds.length === 1;

  return (
    <div ref={ref} className="flex flex-col gap-4">
      <PageHeaderActions>
        <div className="flex w-full flex-col items-stretch gap-2 sm:flex-row sm:flex-wrap sm:items-center sm:justify-end">
          {canPublishNow && selectedRound ? (
            <Button
              type="button"
              disabled={publishing || unpublishing}
              aria-busy={publishing}
              onClick={() => void onPublish(selectedRound)}
            >
              Publish results
            </Button>
          ) : null}
          {canUnpublishNow && selectedRound ? (
            <Button
              type="button"
              variant="outline"
              disabled={publishing || unpublishing}
              aria-busy={unpublishing}
              onClick={() => void onUnpublish(selectedRound)}
            >
              Unpublish results
            </Button>
          ) : null}
          {canImport ? (
            <ImportMarksButton
              kind="assessment"
              options={(data?.options.assessments ?? []).map((item) => ({
                id: item.id,
                name: item.name,
              }))}
              selectedId={activityIds.length === 1 ? activityIds[0] : null}
              importFile={importAssessmentMarks}
              onImported={() => void refetch()}
            />
          ) : null}
          {data && activityIds.length !== 1 ? (
            <DownloadReportHint
              hintId="assessment-download-hint"
              message="Choose one assessment in the Assessment filter to download its report."
            />
          ) : (
            <Button type="button" disabled={!canDownload} onClick={() => setDownloadOpen(true)}>
              <DownloadIcon data-icon="inline-start" aria-hidden="true" />
              Download report
            </Button>
          )}
        </div>
      </PageHeaderActions>

      {isPending && !data ? <ListPageSkeleton kpiCount={5} columns={6} /> : null}

      {isError && !data ? (
        <Card>
          <CardContent className="flex flex-col items-start gap-3 py-8">
            <p className="text-sm text-muted-foreground">Couldn&apos;t load results.</p>
            <Button type="button" variant="outline" onClick={() => void refetch()}>
              Try again
            </Button>
          </CardContent>
        </Card>
      ) : null}

      {data ? (
        <>
          <section className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-5">
            {metrics.map(([label, value, hint]) => (
              <Card key={label}>
                <CardContent className="flex flex-col gap-1">
                  <div className="text-sm text-muted-foreground">{label}</div>
                  <div className="text-2xl font-semibold tabular-nums">{value}</div>
                  <div className="text-xs text-muted-foreground">{hint}</div>
                </CardContent>
              </Card>
            ))}
          </section>

          {showReleaseCard ? (
            <Card>
              <CardContent className="flex flex-col gap-3">
                <div className="flex flex-col gap-1">
                  <p className="text-sm font-medium">Score release</p>
                  <p className="text-xs text-muted-foreground">
                    Publish releases held scores. Unpublish hides every published score for that
                    round until you publish again.
                  </p>
                </div>
                <ul className="flex flex-col">
                  {releaseRounds.map((round) => {
                    const needsPublish = roundNeedsPublish(round);
                    const isPublished = Boolean(round.resultsPublishedAt);
                    return (
                      <li
                        key={round.id}
                        className="flex flex-col gap-2 border-b border-border py-3 last:border-b-0 last:pb-0 sm:flex-row sm:items-center sm:justify-between"
                      >
                        <div className="flex min-w-0 flex-col gap-0.5">
                          <span className="text-sm">
                            {round.assessmentName}
                            <span className="text-muted-foreground"> · {round.name}</span>
                          </span>
                          <span className="text-xs text-muted-foreground">
                            {isPublished && round.resultsPublishedAt && round.withheldCount > 0
                              ? `Published ${formatReportDate(round.resultsPublishedAt)} · ${round.withheldCount} new attempt${round.withheldCount === 1 ? '' : 's'} waiting`
                              : isPublished && round.resultsPublishedAt
                                ? `Published ${formatReportDate(round.resultsPublishedAt)} · visible to students`
                                : 'Not published · scores held'}
                          </span>
                        </div>
                        <div className="flex flex-wrap items-center gap-2">
                          {canPublish && needsPublish ? (
                            <Button
                              type="button"
                              disabled={publishing || unpublishing}
                              aria-busy={publishing}
                              onClick={() => void onPublish(round)}
                            >
                              Publish results
                            </Button>
                          ) : null}
                          {canPublish && isPublished ? (
                            <Button
                              type="button"
                              variant="outline"
                              disabled={publishing || unpublishing}
                              aria-busy={unpublishing}
                              onClick={() => void onUnpublish(round)}
                            >
                              Unpublish results
                            </Button>
                          ) : null}
                          {!canPublish ? (
                            <span className="text-sm text-muted-foreground">
                              {needsPublish ? 'Waiting to publish' : 'Published'}
                            </span>
                          ) : null}
                        </div>
                      </li>
                    );
                  })}
                </ul>
              </CardContent>
            </Card>
          ) : null}

          {showPublish && selectedRound && !showReleaseCard ? (
            <Alert
              className={
                selectedRound.resultsPublishedAt && !legacyHeld && !holdsScores
                  ? 'border-success/40 bg-success/10'
                  : 'border-warning/40 bg-warning/10'
              }
            >
              <AlertTitle>
                {selectedRound.resultsPublishedAt && pendingWithheld
                  ? `Published on ${formatReportDate(selectedRound.resultsPublishedAt)}. ${selectedRound.withheldCount} new attempt${selectedRound.withheldCount === 1 ? '' : 's'} waiting to publish.`
                  : selectedRound.resultsPublishedAt && !holdsScores
                    ? `Results published on ${formatReportDate(selectedRound.resultsPublishedAt)}. Students can see their scores.`
                    : holdsScores
                      ? 'Results not yet visible to students.'
                      : 'Some results are held. Publishing them lets students continue to the next round.'}
              </AlertTitle>
              {canPublishNow || canUnpublishNow ? (
                <AlertDescription className="flex flex-wrap gap-2">
                  {canPublishNow ? (
                    <Button
                      type="button"
                      disabled={publishing || unpublishing}
                      aria-busy={publishing}
                      onClick={() => void onPublish(selectedRound)}
                    >
                      Publish results
                    </Button>
                  ) : null}
                  {canUnpublishNow ? (
                    <Button
                      type="button"
                      variant="outline"
                      disabled={publishing || unpublishing}
                      aria-busy={unpublishing}
                      onClick={() => void onUnpublish(selectedRound)}
                    >
                      Unpublish results
                    </Button>
                  ) : null}
                </AlertDescription>
              ) : null}
            </Alert>
          ) : null}

          <Toolbar
            filters={filters}
            searchPlaceholder="Search name or Registration ID"
            searchValue={search}
            onSearchChange={(value) => {
              setSearch(value);
              setPage(1);
            }}
            actions={
              <>
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <Button type="button" variant="outline">
                      Columns
                    </Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end" className="max-h-80 w-64 overflow-y-auto">
                    {COLUMNS.map((column) => (
                      <DropdownMenuCheckboxItem
                        key={column.key}
                        checked={columns.includes(column.key)}
                        onSelect={(event) => event.preventDefault()}
                        onCheckedChange={(checked) => {
                          if (checked !== true && columns.length === 1) return;
                          toggleColumn(column.key, checked === true);
                        }}
                      >
                        {column.label}
                      </DropdownMenuCheckboxItem>
                    ))}
                  </DropdownMenuContent>
                </DropdownMenu>
                {narrow ? (
                  <RecordSortSelect
                    columns={recordColumns}
                    activeKey={sortKey}
                    direction={sortDir}
                    onSort={toggleSort}
                  />
                ) : null}
                <Button type="button" variant="outline" onClick={clearFilters}>
                  <RotateCcwIcon data-icon="inline-start" />
                  Clear Filters
                </Button>
              </>
            }
          />

          <Card>
            <CardContent className="flex flex-col gap-4">
              <ResponsiveRecords
                caption="Assessment reports"
                rows={data.rows}
                getRowId={(row) => row.id}
                columns={recordColumns}
                narrow={narrow}
                sort={{ key: sortKey, direction: sortDir, onSort: toggleSort }}
                onRowOpen={setOpenRow}
                empty={
                  noRegistrations ? (
                    'No students have registered yet.'
                  ) : (
                    <div className="flex flex-col items-center gap-2 py-6">
                      <p className="font-medium text-foreground">No students match these filters</p>
                      <p>Try clearing a filter or searching for a different name or ID.</p>
                      <Button type="button" variant="outline" onClick={clearFilters}>
                        Clear all filters
                      </Button>
                    </div>
                  )
                }
              />
              <div className="flex flex-col gap-3 border-t pt-4 sm:flex-row sm:items-center sm:justify-between">
                <p className="text-sm text-muted-foreground">
                  Showing {start} to {end} of {total} participants
                </p>
                <div className="list-pager flex flex-nowrap items-center justify-between gap-2 sm:justify-end">
                  <div className="flex min-w-0 items-center gap-2">
                    <span className="text-sm whitespace-nowrap text-muted-foreground">
                      Rows per page
                    </span>
                    <Select
                      value={pageSize}
                      onValueChange={(value) => {
                        setPageSize(value);
                        setPage(1);
                      }}
                    >
                      <SelectTrigger aria-label="Rows per page" className="w-20">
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
                      onClick={() => setPage((value) => Math.max(1, value - 1))}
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
                      onClick={() => setPage((value) => value + 1)}
                    >
                      <ChevronRightIcon />
                    </Button>
                  </div>
                </div>
              </div>
            </CardContent>
          </Card>
        </>
      ) : null}

      <AssessmentReportSheet
        registrationId={openRow?.registrationId ?? null}
        roundId={openRow?.roundId ?? null}
        onOpenChange={(open) => {
          if (open) return;
          const id = openRow?.id;
          setOpenRow(null);
          if (!id) return;
          requestAnimationFrame(() => {
            document.querySelector<HTMLElement>(`[data-row-id="${CSS.escape(id)}"]`)?.focus();
          });
        }}
      />
      <QuizReportDownloadDialog
        open={downloadOpen}
        onOpenChange={setDownloadOpen}
        query={`${query}${query ? '&' : ''}columns=${visible.join(',')}`}
        completed={summary?.completed ?? 0}
        registered={summary?.registered ?? 0}
        onDownloadReport={downloadAssessmentReport}
        absentHint="Adds registered students with no submitted attempt on that round (Not started, and In progress while the assessment is active). Their score columns are left blank."
      />
    </div>
  );
}

function renderCell(key: ColumnKey, row: AssessmentReportRow) {
  switch (key) {
    case 'code':
      return <span className="font-medium">{row.code}</span>;
    case 'name':
      return <span className="font-medium">{row.name}</span>;
    case 'email':
      return row.email;
    case 'phone':
      return row.phone ?? <Dash />;
    case 'assessment':
      return row.assessmentName;
    case 'round':
      return row.roundName;
    case 'attemptsUsed':
      return attemptsLabel(row.attemptsStarted, row.attemptsAllowed);
    case 'score':
      return row.score == null ? (
        <Dash />
      ) : (
        <span className="font-semibold">{formatMarks(row.score)}</span>
      );
    case 'maxScore':
      return row.maxScore == null ? <Dash /> : formatMarks(row.maxScore);
    case 'percent':
      return row.percent == null ? (
        <Dash />
      ) : (
        <span className={percentClass(row.percent, row.passLinePercent)}>{row.percent}%</span>
      );
    case 'result':
      if (row.result == null) return <Dash />;
      return (
        <StatusPill
          value={row.result === 'pass' ? 'Pass' : 'Fail'}
          tone={row.result === 'pass' ? 'ok' : 'er'}
        />
      );
    case 'correct':
      return row.correct == null ? <Dash /> : row.correct;
    case 'questionCount':
      return row.questionCount;
    case 'skipped':
      return row.skipped == null ? <Dash /> : row.skipped;
    case 'negative':
      return row.negative == null ? <Dash /> : negativeLabel(row.negative);
    case 'timeTaken':
      return row.timeTakenSeconds == null ? <Dash /> : formatDuration(row.timeTakenSeconds);
    case 'submitted':
      return row.submittedAt ? formatReportDate(row.submittedAt) : <Dash />;
    case 'autoSubmitted':
      if (row.autoSubmitted == null) return <Dash />;
      if (!row.autoSubmitted) return 'No';
      return (
        <span className="inline-flex flex-col items-start gap-1">
          <StatusPill value="Yes" tone="wn" />
          {row.autoSubmitReason ? (
            <span className="text-xs text-warning">{REASON[row.autoSubmitReason]}</span>
          ) : null}
        </span>
      );
    case 'attemptStatus': {
      const tone =
        row.attemptStatus === 'completed'
          ? 'ok'
          : row.attemptStatus === 'in_progress'
            ? 'wn'
            : 'gy';
      return <StatusPill value={attemptStatusLabel(row.attemptStatus)} tone={tone} />;
    }
    default:
      return <Dash />;
  }
}
