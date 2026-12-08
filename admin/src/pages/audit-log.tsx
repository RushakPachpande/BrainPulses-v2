import { useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router';
import { useQuery } from '@tanstack/react-query';
import { DownloadIcon } from 'lucide-react';
import { toast } from 'sonner';
import { DateRangeFilter } from '@/components/date-range-filter';
import { ListPageSkeleton } from '@/components/loading-skeletons';
import { Toolbar, type ToolbarFilter } from '@/components/toolbar';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { PageHeaderActions } from '@/contexts/page-header';
import { useOrgId } from '@/hooks/use-org-id';
import { ApiError } from '@/lib/api-client';
import { ALL_DATE_RANGE, rangeForPreset, type DateRangeValue } from '@/lib/date-range';
import { adminQueryKeys } from '@/lib/query-keys';
import {
  exportStaffAudit,
  getStaffAudit,
  type StaffAuditQuery,
  type StaffAuditRow,
} from '@/services';

const EXPORTS = [
  { format: 'csv', label: 'CSV' },
  { format: 'xlsx', label: 'Excel' },
  { format: 'pdf', label: 'PDF' },
  { format: 'json', label: 'JSON' },
  { format: 'xml', label: 'XML' },
  { format: 'html', label: 'HTML' },
  { format: 'md', label: 'Markdown' },
] as const;

function initialDateRange(from: string, to: string): DateRangeValue {
  if (!from && !to) return ALL_DATE_RANGE;
  const today = rangeForPreset('today');
  if (from === today.from && to === today.to) return today;
  const last7 = rangeForPreset('last7');
  if (from === last7.from && to === last7.to) return last7;
  return { preset: 'custom', from: from || undefined, to: to || undefined };
}

function formatWhen(value: string) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleString();
}

function dayLabel(value: string) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return 'Unknown date';
  return date.toLocaleDateString(undefined, {
    weekday: 'long',
    month: 'long',
    day: 'numeric',
    year: 'numeric',
  });
}

function relativeTime(value: string) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  const minutes = Math.round((Date.now() - date.getTime()) / 60000);
  if (minutes < 1) return 'just now';
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.round(hours / 24);
  return `${days}d ago`;
}

function clip(value: unknown) {
  const text =
    value === null || value === undefined || value === ''
      ? 'empty'
      : typeof value === 'string'
        ? value
        : JSON.stringify(value);
  return text.length <= 48 ? text : `${text.slice(0, 45)}…`;
}

function previewChanges(changes: StaffAuditRow['changes']) {
  return Object.entries(changes).slice(0, 2);
}

function groupByDay(rows: StaffAuditRow[]) {
  const groups: { label: string; rows: StaffAuditRow[] }[] = [];
  for (const row of rows) {
    const label = dayLabel(row.createdAt);
    const last = groups.at(-1);
    if (!last || last.label !== label) groups.push({ label, rows: [row] });
    else last.rows.push(row);
  }
  return groups;
}

export function AuditLogPage() {
  const orgId = useOrgId();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const [search, setSearch] = useState(searchParams.get('q') ?? '');
  const [dateRange, setDateRange] = useState(() =>
    initialDateRange(searchParams.get('from') ?? '', searchParams.get('to') ?? ''),
  );
  const [reversible, setReversible] = useState<string[]>(
    searchParams.get('reversible') ? [searchParams.get('reversible')!] : [],
  );
  const [page, setPage] = useState(Number(searchParams.get('page') ?? '1') || 1);
  const [pageSize, setPageSize] = useState(searchParams.get('limit') ?? '20');
  const [exporting, setExporting] = useState<string | null>(null);

  const query: StaffAuditQuery = {
    page,
    limit: Number(pageSize),
    q: search.trim() || undefined,
    from: dateRange.from,
    to: dateRange.to,
    reversible: reversible.length === 1 ? (reversible[0] as 'true' | 'false') : '',
  };

  const listQuery = useQuery({
    queryKey: adminQueryKeys.staffAudit(orgId, JSON.stringify(query)),
    queryFn: ({ signal }) => getStaffAudit(query, signal),
    enabled: Boolean(orgId),
  });

  const filters: ToolbarFilter[] = [
    {
      name: 'Reversible',
      options: [
        { value: 'true', label: 'Yes' },
        { value: 'false', label: 'No' },
      ],
      values: reversible,
      onValuesChange: (values) => {
        setReversible(values);
        setPage(1);
      },
    },
  ];

  function clearFilters() {
    setSearch('');
    setDateRange(ALL_DATE_RANGE);
    setReversible([]);
    setPage(1);
    setSearchParams({});
  }

  async function onExport(format: (typeof EXPORTS)[number]['format']) {
    setExporting(format);
    try {
      await exportStaffAudit(format, { ...query, page: undefined, limit: undefined });
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'Could not export the audit log.');
    } finally {
      setExporting(null);
    }
  }

  const rows = listQuery.data?.data ?? [];
  const pageInfo = listQuery.data?.page;
  const total = pageInfo?.total ?? 0;
  const start = total === 0 ? 0 : (page - 1) * Number(pageSize) + 1;
  const end = total === 0 ? 0 : start + rows.length - 1;

  return (
    <div className="flex flex-col gap-4">
      <PageHeaderActions>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button
              type="button"
              variant="outline"
              className="w-full sm:w-auto"
              disabled={exporting !== null}
            >
              <DownloadIcon data-icon="inline-start" />
              {exporting ? 'Exporting…' : 'Export'}
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="min-w-44">
            {EXPORTS.map((item) => (
              <DropdownMenuItem
                key={item.format}
                className="min-h-(--control-h)"
                disabled={exporting !== null}
                onSelect={() => void onExport(item.format)}
              >
                {item.label}
              </DropdownMenuItem>
            ))}
          </DropdownMenuContent>
        </DropdownMenu>
      </PageHeaderActions>

      <Toolbar
        filters={filters}
        searchValue={search}
        onSearchChange={(value) => {
          setSearch(value);
          setPage(1);
        }}
        searchPlaceholder="Search users, actions, targets, or field values"
        dateRange={
          <DateRangeFilter
            value={dateRange}
            onApply={(next) => {
              setDateRange(next);
              setPage(1);
            }}
          />
        }
        actions={
          <Button type="button" variant="outline" className="sm:ml-auto" onClick={clearFilters}>
            Clear Filters
          </Button>
        }
      />

      {listQuery.isPending ? <ListPageSkeleton columns={6} kpiCount={0} /> : null}
      {listQuery.isError ? (
        <p className="text-sm font-medium text-destructive" role="alert">
          {listQuery.error instanceof ApiError
            ? listQuery.error.message
            : 'Could not load the audit log.'}
        </p>
      ) : null}

      {listQuery.isSuccess ? (
        <Card>
          {rows.length === 0 ? (
            <p className="p-4 text-sm">No audit events match these filters.</p>
          ) : (
            groupByDay(rows).map((group) => (
              <section key={group.label}>
                <h2 className="bg-muted px-4 py-2 text-sm font-medium text-foreground">
                  {group.label}
                </h2>
                <ul>
                  {group.rows.map((row) => {
                    const fields = previewChanges(row.changes);
                    return (
                      <li key={row.id}>
                        <button
                          type="button"
                          className="flex w-full flex-col gap-1 border-t px-4 py-3 text-left hover:bg-muted/60"
                          onClick={() => void navigate(`/settings/audit-log/${row.id}`)}
                        >
                          <span className="flex flex-col gap-1 sm:flex-row sm:items-baseline sm:justify-between">
                            <span>
                              <span className="font-medium">{row.actorName}</span>{' '}
                              <span>{row.summary}</span>
                            </span>
                            <span className="text-sm text-muted-foreground">
                              {relativeTime(row.createdAt)}
                              <span className="px-1">·</span>
                              <time dateTime={row.createdAt}>{formatWhen(row.createdAt)}</time>
                            </span>
                          </span>
                          <span className="text-sm text-muted-foreground">
                            {row.targetType}
                            {row.targetId ? ` · ${row.targetId}` : ''}
                            <span className="px-1">·</span>
                            {row.reversible ? 'Can roll back' : 'Not reversible'}
                          </span>
                          {fields.map(([field, change]) => (
                            <span key={field} className="truncate text-sm text-muted-foreground">
                              <span className="text-foreground">{field}</span>:{' '}
                              {clip(change.before)} → {clip(change.after)}
                            </span>
                          ))}
                        </button>
                      </li>
                    );
                  })}
                </ul>
              </section>
            ))
          )}
          <div className="flex flex-col gap-3 border-t p-4 sm:flex-row sm:items-center sm:justify-between">
            <p className="text-sm text-muted-foreground">
              Showing {start} to {end} of {total} events
            </p>
            <div className="flex flex-wrap items-center gap-2">
              <Select
                value={pageSize}
                onValueChange={(value) => {
                  setPageSize(value);
                  setPage(1);
                }}
              >
                <SelectTrigger aria-label="Rows" className="w-24">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="10">10</SelectItem>
                  <SelectItem value="20">20</SelectItem>
                  <SelectItem value="50">50</SelectItem>
                </SelectContent>
              </Select>
              <Button
                type="button"
                variant="outline"
                disabled={page <= 1}
                onClick={() => setPage((current) => Math.max(1, current - 1))}
              >
                Previous
              </Button>
              <Button
                type="button"
                variant="outline"
                disabled={!pageInfo || page >= pageInfo.pageCount}
                onClick={() => setPage((current) => current + 1)}
              >
                Next
              </Button>
            </div>
          </div>
        </Card>
      ) : null}
    </div>
  );
}
