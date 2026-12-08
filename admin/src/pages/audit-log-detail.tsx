import { useState } from 'react';
import { Link, useParams } from 'react-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeftIcon } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { ApiError } from '@/lib/api-client';
import { adminQueryKeys } from '@/lib/query-keys';
import { useOrgId } from '@/hooks/use-org-id';
import { AuditRollbackDialog } from '@/pages/audit-rollback-dialog';
import { getStaffAuditEvent, rollbackStaffAudit } from '@/services';

function showValue(value: unknown) {
  if (value === null || value === undefined || value === '') return '—';
  if (typeof value === 'string') return value;
  return JSON.stringify(value);
}

function changeLabel(before: unknown, after: unknown) {
  const empty = (value: unknown) => value === null || value === undefined || value === '';
  if (empty(before) && !empty(after)) return 'Added';
  if (!empty(before) && empty(after)) return 'Removed';
  return 'Changed';
}

export function AuditLogDetailPage() {
  const { auditId = '' } = useParams();
  const orgId = useOrgId();
  const queryClient = useQueryClient();
  const [open, setOpen] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const detail = useQuery({
    queryKey: adminQueryKeys.staffAuditDetail(orgId, auditId),
    queryFn: ({ signal }) => getStaffAuditEvent(auditId, signal),
    enabled: Boolean(orgId && auditId),
  });

  const row = detail.data;
  const changes = row ? Object.entries(row.changes ?? {}) : [];

  async function onRollback(confirmation: string) {
    setBusy(true);
    setError('');
    try {
      await rollbackStaffAudit(auditId, confirmation);
      toast.success('Change rolled back.');
      setOpen(false);
      await queryClient.invalidateQueries({ queryKey: ['admin', 'staff-audit'] });
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not roll back this change.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex flex-col gap-4">
      <Button asChild variant="ghost" className="-ml-3 mb-1 w-fit">
        <Link to="/settings/audit-log">
          <ArrowLeftIcon data-icon="inline-start" /> Back to audit log
        </Link>
      </Button>

      {detail.isPending ? <p>Loading audit event…</p> : null}
      {detail.isError ? (
        <p className="text-sm font-medium text-destructive" role="alert">
          {detail.error instanceof ApiError ? detail.error.message : 'Could not load this event.'}
        </p>
      ) : null}

      {row ? (
        <>
          <Card>
            <CardHeader>
              <CardTitle>{row.summary}</CardTitle>
            </CardHeader>
            <CardContent className="grid grid-cols-1 gap-3 text-sm sm:grid-cols-2">
              <p>
                <span className="text-muted-foreground">When</span>
                <span className="block">{new Date(row.createdAt).toLocaleString()}</span>
              </p>
              <p>
                <span className="text-muted-foreground">User</span>
                <span className="block font-medium">{row.actorName}</span>
                <span className="block">{row.actorEmail}</span>
                <span className="block">{row.actorRole}</span>
              </p>
              <p>
                <span className="text-muted-foreground">Action</span>
                <span className="block">{row.action}</span>
              </p>
              <p>
                <span className="text-muted-foreground">Target</span>
                <span className="block">
                  {row.targetType}
                  {row.targetId ? ` · ${row.targetId}` : ''}
                </span>
              </p>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Changes</CardTitle>
            </CardHeader>
            <CardContent className="flex flex-col gap-3">
              {changes.length === 0 ? (
                <p className="text-sm">No field values were stored.</p>
              ) : null}
              {changes.map(([field, change]) => {
                const label = changeLabel(change.before, change.after);
                const tone =
                  label === 'Added'
                    ? 'text-success'
                    : label === 'Removed'
                      ? 'text-destructive'
                      : 'text-foreground';
                return (
                  <div key={field} className="grid grid-cols-1 gap-2 border-b pb-3 sm:grid-cols-3">
                    <p className="font-medium">
                      {field} <span className={tone}>{label}</span>
                    </p>
                    <p>
                      <span className="text-muted-foreground">Before</span>
                      <span className="block wrap-break-word">{showValue(change.before)}</span>
                    </p>
                    <p>
                      <span className="text-muted-foreground">After</span>
                      <span className="block wrap-break-word">{showValue(change.after)}</span>
                    </p>
                  </div>
                );
              })}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Rollback</CardTitle>
            </CardHeader>
            <CardContent className="flex flex-col items-start gap-3">
              {row.rollbackAvailable ? (
                <Button type="button" onClick={() => setOpen(true)}>
                  Roll back
                </Button>
              ) : (
                <p>{row.rollbackBlock ?? row.reason ?? 'This action cannot be rolled back.'}</p>
              )}
            </CardContent>
          </Card>

          <AuditRollbackDialog
            open={open}
            error={error}
            busy={busy}
            onOpenChange={setOpen}
            onConfirm={(confirmation) => void onRollback(confirmation)}
          />
        </>
      ) : null}
    </div>
  );
}
