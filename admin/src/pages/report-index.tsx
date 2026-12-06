import { useMemo, useState } from 'react';
import { Link, Navigate, useNavigate, useSearchParams } from 'react-router';
import { useQuery } from '@tanstack/react-query';
import { ChevronLeftIcon, ChevronRightIcon, RotateCcwIcon } from 'lucide-react';
import { ListPageSkeleton } from '@/components/loading-skeletons';
import { ResponsiveRecords, type RecordColumn } from '@/components/responsive-records';
import { FlowStatusPill, StatusPill } from '@/components/status-pill';
import { Toolbar, type ToolbarFilter } from '@/components/toolbar';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { useContainerNarrow } from '@/hooks/use-container-narrow';
import { useOrgId } from '@/hooks/use-org-id';
import { adminQueryKeys } from '@/lib/query-keys';
import {
  getAssessmentReportOverview,
  type AssessmentOverviewActivity,
} from '@/services/assessment-reports';
import { getQuizReportOverview, type QuizOverviewActivity } from '@/services/quiz-reports';

type ReportIndexKind = 'assessment' | 'quiz';

const STATUS_OPTIONS = [
  { value: 'active', label: 'Active' },
  { value: 'expired', label: 'Expired' },
  { value: 'inactive', label: 'Inactive' },
];

function releaseHref(kind: ReportIndexKind, activityId: string, targetId: string | null) {
  if (kind === 'quiz') return `/quizzes/${activityId}/results`;
  if (!targetId) return null;
  return `/assessments/${activityId}/rounds/${targetId}/results`;
}

function OpenAssessmentReport({ activityId }: { activityId: string }) {
  const orgId = useOrgId();
  const query = useMemo(() => {
    const params = new URLSearchParams();
    params.set('activityId', activityId);
    return params.toString();
  }, [activityId]);
  const { data, isPending, isError, refetch } = useQuery({
    queryKey: adminQueryKeys.assessmentReportOverview(orgId, query),
    queryFn: ({ signal }) => getAssessmentReportOverview(query, signal),
    enabled: Boolean(orgId),
  });
  const activity = data?.activities[0];
  const roundId = activity?.release.targetId ?? activity?.rounds[0]?.id ?? null;
  if (activity && roundId) {
    return <Navigate to={`/assessments/${activity.id}/rounds/${roundId}/results`} replace />;
  }
  if (isPending && !data) return <ListPageSkeleton kpiCount={3} columns={4} />;
  return (
    <Card>
      <CardContent className="flex flex-col items-start gap-3 py-8">
        <p className="text-sm text-muted-foreground">
          {isError
            ? "Couldn't open this assessment."
            : 'This assessment has no rounds to report on.'}
        </p>
        {isError ? (
          <Button type="button" variant="outline" onClick={() => void refetch()}>
            Try again
          </Button>
        ) : (
          <Button asChild variant="outline">
            <Link to="/assessments/reports">Back to reports</Link>
          </Button>
        )}
      </CardContent>
    </Card>
  );
}

export function ReportIndexPage({ kind }: { kind: ReportIndexKind }) {
  const [searchParams] = useSearchParams();
  const legacyActivity = searchParams.get('activityId');
  const legacyRound = searchParams.get('roundId');
  if (kind === 'assessment' && legacyActivity && legacyRound) {
    return <Navigate to={`/assessments/${legacyActivity}/rounds/${legacyRound}/results`} replace />;
  }
  if (kind === 'assessment' && legacyActivity) {
    return <OpenAssessmentReport activityId={legacyActivity} />;
  }
  if (kind === 'quiz' && legacyActivity) {
    return <Navigate to={`/quizzes/${legacyActivity}/results`} replace />;
  }
  return <ReportIndexBody kind={kind} />;
}

function ReportIndexBody({ kind }: { kind: ReportIndexKind }) {
  const navigate = useNavigate();
  const orgId = useOrgId();
  const { narrow, ref } = useContainerNarrow();
  const [search, setSearch] = useState('');
  const [statuses, setStatuses] = useState<string[]>([]);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState('10');
  const isQuiz = kind === 'quiz';
  const label = isQuiz ? 'Quiz' : 'Assessment';

  const query = useMemo(() => {
    const params = new URLSearchParams();
    if (search.trim()) params.set('q', search.trim());
    for (const status of statuses) {
      params.append(isQuiz ? 'quizStatus' : 'activityStatus', status);
    }
    params.set('page', String(page));
    params.set('pageSize', pageSize);
    return params.toString();
  }, [isQuiz, page, pageSize, search, statuses]);

  const assessmentQuery = useQuery({
    queryKey: adminQueryKeys.assessmentReportOverview(orgId, query),
    queryFn: ({ signal }) => getAssessmentReportOverview(query, signal),
    enabled: Boolean(orgId) && !isQuiz,
  });
  const quizQuery = useQuery({
    queryKey: adminQueryKeys.quizReportOverview(orgId, query),
    queryFn: ({ signal }) => getQuizReportOverview(query, signal),
    enabled: Boolean(orgId) && isQuiz,
  });
  const active = isQuiz ? quizQuery : assessmentQuery;
  const data = active.data;
  const rows = data?.activities ?? [];

  const filters: ToolbarFilter[] = [
    {
      name: `${label} status`,
      values: statuses,
      onValuesChange: (values) => {
        setStatuses(values);
        setPage(1);
      },
      options: STATUS_OPTIONS,
    },
  ];

  const columns: RecordColumn<AssessmentOverviewActivity | QuizOverviewActivity>[] = [
    {
      key: 'name',
      label,
      placement: 'title',
      render: (row) => <span className="font-medium">{row.name}</span>,
    },
    {
      key: 'status',
      label: 'Status',
      placement: 'status',
      render: (row) => <FlowStatusPill status={row.displayStatus} />,
    },
    ...(isQuiz
      ? []
      : [
          {
            key: 'rounds',
            label: 'Rounds',
            placement: 'primary' as const,
            tableClassName: 'tabular-nums',
            render: (row: AssessmentOverviewActivity | QuizOverviewActivity) =>
              'roundCount' in row ? row.roundCount : '—',
          },
        ]),
    {
      key: 'registered',
      label: 'Registered',
      placement: 'primary',
      tableClassName: 'tabular-nums',
      render: (row) => row.registered,
    },
    {
      key: 'completed',
      label: 'Completed',
      placement: 'details',
      tableClassName: 'tabular-nums',
      render: (row) => row.completed,
    },
    {
      key: 'notStarted',
      label: 'Not started',
      placement: 'details',
      tableClassName: 'tabular-nums',
      render: (row) => row.notStarted,
    },
    {
      key: 'release',
      label: 'Score release',
      placement: 'primary',
      render: (row) => {
        const href = releaseHref(kind, row.id, row.release.targetId);
        const pill = <StatusPill value={row.release.label} tone={row.release.tone} />;
        if (!href) return pill;
        return (
          <Link to={href} className="inline-flex" onClick={(event) => event.stopPropagation()}>
            {pill}
          </Link>
        );
      },
    },
  ];

  function openRow(row: AssessmentOverviewActivity | QuizOverviewActivity) {
    const href = releaseHref(kind, row.id, row.release.targetId);
    if (href) navigate(href);
  }

  const summary = data?.summary;
  const metrics = [
    [isQuiz ? 'Quizzes' : 'Assessments', summary ? String(summary.total) : '—'],
    ['Active', summary ? String(summary.active) : '—'],
    ['Waiting to publish', summary ? String(summary.waitingToPublish) : '—'],
  ] as const;
  const total = data?.page.total ?? 0;
  const currentPage = data?.page.page ?? page;
  const size = data?.page.pageSize ?? Number(pageSize);
  const start = total === 0 ? 0 : (currentPage - 1) * size + 1;
  const end = Math.min(currentPage * size, total);
  const pageCount = data?.page.pageCount ?? 1;

  return (
    <div ref={ref} className="flex flex-col gap-4">
      {active.isPending && !data ? <ListPageSkeleton kpiCount={3} columns={5} /> : null}
      {active.isError && !data ? (
        <Card>
          <CardContent className="flex flex-col items-start gap-3 py-8">
            <p className="text-sm text-muted-foreground">Couldn&apos;t load reports.</p>
            <Button type="button" variant="outline" onClick={() => void active.refetch()}>
              Try again
            </Button>
          </CardContent>
        </Card>
      ) : null}
      {data ? (
        <>
          <section className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            {metrics.map(([metric, value]) => (
              <Card key={metric}>
                <CardContent className="flex flex-col gap-1">
                  <div className="text-sm text-muted-foreground">{metric}</div>
                  <div className="text-2xl font-semibold tabular-nums">{value}</div>
                </CardContent>
              </Card>
            ))}
          </section>
          <Toolbar
            filters={filters}
            searchPlaceholder={`Search ${label.toLowerCase()} name`}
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
                  setStatuses([]);
                  setPage(1);
                }}
              >
                <RotateCcwIcon data-icon="inline-start" />
                Clear Filters
              </Button>
            }
          />
          <Card>
            <CardContent className="flex flex-col gap-4">
              <ResponsiveRecords
                caption={`${label} reports`}
                rows={rows}
                getRowId={(row) => row.id}
                columns={columns}
                narrow={narrow}
                onRowOpen={openRow}
                empty={
                  search || statuses.length > 0
                    ? `No ${label.toLowerCase()}s match these filters.`
                    : `No ${label.toLowerCase()}s yet.`
                }
              />
              <div className="flex flex-col gap-3 border-t pt-4 sm:flex-row sm:items-center sm:justify-between">
                <p className="text-sm text-muted-foreground">
                  Showing {start} to {end} of {total} {isQuiz ? 'quizzes' : 'assessments'}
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
    </div>
  );
}
