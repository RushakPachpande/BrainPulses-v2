import { useId, useMemo, useState, type FormEvent } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { PlusIcon } from 'lucide-react';
import { toast } from 'sonner';
import { FormDialog } from '@/components/form-dialog';
import { ListPageSkeleton } from '@/components/loading-skeletons';
import { RowActions } from '@/components/row-actions';
import { AccountStatusPill } from '@/components/status-pill';
import { Toolbar } from '@/components/toolbar';
import { confirmSensitiveDelete, useConfirm } from '@/components/use-confirm';
import { SaveButton } from '@/components/save-button';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Checkbox } from '@/components/ui/checkbox';
import { Field, FieldGroup, FieldLabel } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { PasswordInput } from '@/components/password-input';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { useAuth } from '@/contexts/auth-context';
import { PageHeaderActions } from '@/contexts/page-header';
import { useOrgId } from '@/hooks/use-org-id';
import { ApiError } from '@/lib/api-client';
import { adminQueryKeys } from '@/lib/query-keys';
import { ResetPasswordDialog } from '@/pages/reset-password-dialog';
import {
  createAuditAdmin,
  deleteAuditAdmin,
  getAuditAdmins,
  resetAuditAdminPassword,
  updateAuditAdmin,
  type AdminUser,
} from '@/services';

const EMPTY: AdminUser[] = [];

export function AuditAdminsPage() {
  const auth = useAuth();
  const orgId = useOrgId();
  const confirm = useConfirm();
  const queryClient = useQueryClient();
  const actorUserId = auth.status === 'authenticated' ? auth.user.id : null;
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState('10');
  const [editor, setEditor] = useState<'create' | AdminUser | null>(null);
  const [resetTarget, setResetTarget] = useState<AdminUser | null>(null);
  const [resetting, setResetting] = useState(false);
  const listQuery = useQuery({
    queryKey: adminQueryKeys.auditAdmins(orgId),
    queryFn: ({ signal }) => getAuditAdmins(signal),
    enabled: Boolean(orgId),
  });
  const rows = listQuery.data ?? EMPTY;
  const filtered = useMemo(() => {
    const needle = search.trim().toLowerCase();
    if (!needle) return rows;
    return rows.filter(
      (row) => row.name.toLowerCase().includes(needle) || row.email.toLowerCase().includes(needle),
    );
  }, [rows, search]);
  const size = Number(pageSize);
  const start = filtered.length === 0 ? 0 : (page - 1) * size + 1;
  const pageRows = filtered.slice((page - 1) * size, page * size);
  const end = filtered.length === 0 ? 0 : start + pageRows.length - 1;

  async function onDelete(user: AdminUser) {
    if (!user.id || user.userId === actorUserId) return;
    const password = await confirmSensitiveDelete(confirm, {
      title: `Delete “${user.name}”?`,
      description: 'Permanently removes this audit admin. This cannot be undone.',
      details: [
        'Their membership is removed from every organization they audit.',
        'They cannot sign in again.',
      ],
      confirmLabel: 'Delete permanently',
    });
    if (!password) return;
    try {
      await deleteAuditAdmin(user.id, password);
      toast.success('Audit admin deleted.');
      await queryClient.invalidateQueries({ queryKey: ['admin', 'audit-admins'] });
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'Could not delete this audit admin.');
    }
  }

  async function onReset(payload: {
    password: string;
    confirmPassword: string;
    mustChangePassword: boolean;
  }) {
    if (!resetTarget?.id) return;
    setResetting(true);
    try {
      const result = await resetAuditAdminPassword(resetTarget.id, payload);
      setResetTarget(null);
      toast.success(
        result.self
          ? 'Password reset. Sign in with your new password.'
          : 'Password reset. They must change it at next login.',
      );
      if (result.self) await auth.signOut();
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'Could not reset the password.');
    } finally {
      setResetting(false);
    }
  }

  return (
    <div className="flex flex-col gap-4">
      <PageHeaderActions>
        <Button type="button" className="w-full sm:w-auto" onClick={() => setEditor('create')}>
          <PlusIcon data-icon="inline-start" />
          Create audit admin
        </Button>
      </PageHeaderActions>
      <Toolbar
        filters={[]}
        searchValue={search}
        onSearchChange={(value) => {
          setSearch(value);
          setPage(1);
        }}
        searchPlaceholder="Search audit admins"
        actions={
          <Button
            type="button"
            variant="outline"
            className="sm:ml-auto"
            onClick={() => {
              setSearch('');
              setPage(1);
            }}
          >
            Clear Filters
          </Button>
        }
      />
      {listQuery.isPending ? <ListPageSkeleton columns={4} kpiCount={0} /> : null}
      {listQuery.isError ? (
        <p className="text-sm font-medium text-destructive" role="alert">
          {listQuery.error instanceof ApiError
            ? listQuery.error.message
            : 'Could not load audit admins.'}
        </p>
      ) : null}
      {listQuery.isSuccess ? (
        <Card>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Name</TableHead>
                <TableHead>Email</TableHead>
                <TableHead>Status</TableHead>
                <TableHead>Last login</TableHead>
                <TableHead className="w-12">
                  <span className="sr-only">Actions</span>
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {pageRows.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={5}>No audit admins match this search.</TableCell>
                </TableRow>
              ) : (
                pageRows.map((user) => (
                  <TableRow key={user.id}>
                    <TableCell className="font-medium">{user.name}</TableCell>
                    <TableCell>{user.email}</TableCell>
                    <TableCell>
                      <AccountStatusPill value={user.status} />
                    </TableCell>
                    <TableCell>{user.lastLogin}</TableCell>
                    <TableCell>
                      <RowActions
                        presentation="menu"
                        edit={user.id ? { onClick: () => setEditor(user) } : undefined}
                        resetPassword={
                          user.id ? { onClick: () => setResetTarget(user) } : undefined
                        }
                        remove={
                          user.id && user.userId !== actorUserId
                            ? { label: 'Delete', onClick: () => void onDelete(user) }
                            : undefined
                        }
                      />
                    </TableCell>
                  </TableRow>
                ))
              )}
            </TableBody>
          </Table>
          <div className="flex flex-col gap-3 border-t p-4 sm:flex-row sm:items-center sm:justify-between">
            <p className="text-sm text-muted-foreground">
              Showing {start} to {end} of {filtered.length} audit admins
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
                disabled={end >= filtered.length}
                onClick={() => setPage((current) => current + 1)}
              >
                Next
              </Button>
            </div>
          </div>
        </Card>
      ) : null}
      <AuditAdminDialog
        key={editor === 'create' ? 'create' : (editor?.id ?? 'closed')}
        target={editor}
        onOpenChange={(open) => {
          if (!open) setEditor(null);
        }}
        onSaved={() => {
          setEditor(null);
          void queryClient.invalidateQueries({ queryKey: ['admin', 'audit-admins'] });
        }}
      />
      <ResetPasswordDialog
        open={resetTarget !== null}
        userName={resetTarget?.name ?? ''}
        saving={resetting}
        onOpenChange={(open) => {
          if (!open) setResetTarget(null);
        }}
        onSubmit={onReset}
      />
    </div>
  );
}

function AuditAdminDialog({
  target,
  onOpenChange,
  onSaved,
}: {
  target: 'create' | AdminUser | null;
  onOpenChange: (open: boolean) => void;
  onSaved: () => void;
}) {
  const formId = useId();
  const open = target !== null;
  const editing = target !== null && target !== 'create' ? target : null;
  const [name, setName] = useState(editing?.name ?? '');
  const [email, setEmail] = useState(editing?.email ?? '');
  const [password, setPassword] = useState('');
  const [active, setActive] = useState(editing ? editing.status === 'Active' : true);
  const [saving, setSaving] = useState(false);

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSaving(true);
    try {
      if (editing?.id) {
        await updateAuditAdmin(editing.id, {
          name: name.trim(),
          email: email.trim(),
          isActive: active,
        });
        toast.success('Audit admin updated.');
      } else {
        await createAuditAdmin({
          name: name.trim(),
          email: email.trim(),
          password,
          isActive: active,
        });
        toast.success('Audit admin created.');
      }
      onSaved();
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'Could not save this audit admin.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <FormDialog
      open={open}
      onOpenChange={onOpenChange}
      title={editing ? 'Edit audit admin' : 'Create audit admin'}
      description="This account can review the audit log in every organization you audit."
      busy={saving}
      footer={
        <>
          <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <SaveButton pending={saving} form={formId}>
            Save
          </SaveButton>
        </>
      }
    >
      {open ? (
        <form
          id={formId}
          className="flex flex-col gap-4"
          onSubmit={(event) => void onSubmit(event)}
        >
          <FieldGroup>
            <Field>
              <FieldLabel htmlFor={`${formId}-name`}>Name</FieldLabel>
              <Input
                id={`${formId}-name`}
                value={name}
                onChange={(event) => setName(event.target.value)}
                required
              />
            </Field>
            <Field>
              <FieldLabel htmlFor={`${formId}-email`}>Email</FieldLabel>
              <Input
                id={`${formId}-email`}
                type="email"
                value={email}
                onChange={(event) => setEmail(event.target.value)}
                required
              />
            </Field>
            {editing ? null : (
              <Field>
                <FieldLabel htmlFor={`${formId}-password`}>Password</FieldLabel>
                <PasswordInput
                  id={`${formId}-password`}
                  value={password}
                  onChange={(event) => setPassword(event.target.value)}
                  autoComplete="new-password"
                  required
                  minLength={8}
                />
              </Field>
            )}
            <div className="flex items-center gap-2">
              <Checkbox
                id={`${formId}-active`}
                checked={active}
                onCheckedChange={(checked) => setActive(checked === true)}
              />
              <Label htmlFor={`${formId}-active`}>Active</Label>
            </div>
          </FieldGroup>
        </form>
      ) : null}
    </FormDialog>
  );
}
