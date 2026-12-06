import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { toast } from 'sonner';
import {
  ChevronDownIcon,
  DownloadIcon,
  FileSpreadsheetIcon,
  PlusIcon,
  UploadIcon,
} from 'lucide-react';
import { cn } from '@/lib/utils';
import { ImportResultDialog } from '@/components/import-result-dialog';
import { QuestionImportUpdatesDialog } from '@/components/question-import-updates-dialog';
import {
  importResultFromCounts,
  importResultFromError,
  type ImportResultView,
} from '@/components/import-result';
import { RowActions } from '@/components/row-actions';
import { AccountStatusPill } from '@/components/status-pill';
import { Toolbar, type ToolbarFilter } from '@/components/toolbar';
import { selectionMatches } from '@/lib/multi-select';
import { confirmSensitiveDelete, useConfirm } from '@/components/use-confirm';
import { useOrgId } from '@/hooks/use-org-id';
import { ApiError } from '@/lib/api-client';
import { adminQueryKeys } from '@/lib/query-keys';
import { Button } from '@/components/ui/button';
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Checkbox } from '@/components/ui/checkbox';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import {
  addBankQuestion,
  deleteBankQuestion,
  deleteBankQuestions,
  downloadBankQuestionsSample,
  exportBankQuestions,
  getQuestionBank,
  importBankQuestions,
  setBankQuestionsActive,
  updateBankQuestion,
  type BankQuestionItem,
  type QuestionImportUpdate,
} from '@/services';
import {
  draftFromItem,
  draftToPayloadForKind,
  emptyDraft,
  validateDraft,
  type QuestionDraft,
} from './bank-question-draft';
import { BankQuestionDialog } from './bank-question-form';
import { bankQuestionTypeLabel, typesForKind } from './bank-question-types';

type DialogMode =
  | null
  | { kind: 'add' }
  | { kind: 'edit'; questionId: string }
  | { kind: 'view'; questionId: string };

function isQuestionActive(item: BankQuestionItem) {
  return item.isActive !== false;
}

export function QuizQuestionsPanel({
  bankId,
  readOnly,
  onEnsureBank,
  onCount,
  kind = 'quiz',
  collapsible = false,
}: {
  bankId: string | null;
  readOnly: boolean;
  kind?: 'quiz' | 'assessment';
  onEnsureBank: () => Promise<string | null>;
  onCount?: (count: number) => void;
  /** Round editors can close the question list. The quiz step keeps it open. */
  collapsible?: boolean;
}) {
  const confirm = useConfirm();
  const orgId = useOrgId();
  const queryClient = useQueryClient();
  const fileInputRef = useRef<HTMLInputElement>(null);
  const bankQuery = useQuery({
    queryKey: adminQueryKeys.bank(orgId, bankId ?? ''),
    queryFn: ({ signal }) => getQuestionBank(bankId ?? '', signal),
    enabled: Boolean(orgId && bankId),
  });
  const questions = useMemo(() => bankQuery.data?.items ?? [], [bankQuery.data]);
  const loading = Boolean(bankId) && bankQuery.isPending && !bankQuery.data;
  const [saving, setSaving] = useState(false);
  const [importing, setImporting] = useState(false);
  const [bulkAction, setBulkAction] = useState<'activate' | 'deactivate' | 'delete' | null>(null);
  const [statusFilter, setStatusFilter] = useState<string[]>([]);
  const [typeFilter, setTypeFilter] = useState<string[]>([]);
  const [search, setSearch] = useState('');
  const [selected, setSelected] = useState<Set<string>>(() => new Set());
  const [dialog, setDialog] = useState<DialogMode>(null);
  const [draft, setDraft] = useState<QuestionDraft>(() => emptyDraft('single_mcq'));
  const [importResult, setImportResult] = useState<ImportResultView | null>(null);
  const [pendingUpdates, setPendingUpdates] = useState<{
    created: number;
    updates: QuestionImportUpdate[];
    issues: string[];
  } | null>(null);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState('10');
  const onCountRef = useRef(onCount);
  onCountRef.current = onCount;
  const questionsPanelId = useId();
  const [questionsOpen, setQuestionsOpen] = useState(false);
  const showQuestions = !collapsible || questionsOpen;

  useEffect(() => {
    if (!bankId) {
      setSelected(new Set());
      onCountRef.current?.(0);
      return;
    }
    if (!bankQuery.data) return;
    onCountRef.current?.(bankQuery.data.items.filter((item) => isQuestionActive(item)).length);
  }, [bankId, bankQuery.data]);

  useEffect(() => {
    if (!bankId || !bankQuery.isError) return;
    const err = bankQuery.error;
    toast.error(err instanceof ApiError ? err.message : 'Could not load questions.');
  }, [bankId, bankQuery.error, bankQuery.isError]);

  async function reload(id: string) {
    await queryClient.invalidateQueries({ queryKey: adminQueryKeys.bank(orgId, id) });
    setSelected(new Set());
  }

  async function resolveBankId() {
    if (bankId) return bankId;
    return onEnsureBank();
  }

  const filteredQuestions = useMemo(() => {
    const q = search.trim().toLowerCase();
    return questions.filter((item) => {
      if (!selectionMatches(statusFilter, isQuestionActive(item) ? 'Active' : 'Inactive')) {
        return false;
      }
      if (!selectionMatches(typeFilter, item.type)) {
        return false;
      }
      if (!q) return true;
      return (
        item.question.toLowerCase().includes(q) ||
        item.code.toLowerCase().includes(q) ||
        item.type.toLowerCase().includes(q)
      );
    });
  }, [questions, search, statusFilter, typeFilter]);

  const size = Number(pageSize);
  const pageCount = Math.max(1, Math.ceil(filteredQuestions.length / size));
  const safePage = Math.min(page, pageCount);
  const start = (safePage - 1) * size;
  const pageRows = filteredQuestions.slice(start, start + size);
  const end = start + pageRows.length;

  const filteredIds = pageRows.map((item) => item.id);
  const allFilteredSelected = filteredIds.length > 0 && filteredIds.every((id) => selected.has(id));
  const someFilteredSelected = filteredIds.some((id) => selected.has(id));

  const selectedRows = filteredQuestions.filter((item) => selected.has(item.id));
  const activeIds = selectedRows.filter((item) => isQuestionActive(item)).map((item) => item.id);
  const inactiveIds = selectedRows.filter((item) => !isQuestionActive(item)).map((item) => item.id);

  const filters: ToolbarFilter[] = [
    {
      name: 'Status',
      options: ['Active', 'Inactive'],
      values: statusFilter,
      onValuesChange: setStatusFilter,
    },
    {
      name: 'Type',
      options: [...typesForKind(kind)],
      values: typeFilter,
      onValuesChange: setTypeFilter,
    },
  ];

  function openAdd() {
    setDraft(emptyDraft('single_mcq'));
    setDialog({ kind: 'add' });
  }

  function openEdit(item: BankQuestionItem) {
    setDraft(draftFromItem(item));
    setDialog({ kind: 'edit', questionId: item.id });
  }

  function openView(item: BankQuestionItem) {
    setDraft(draftFromItem(item));
    setDialog({ kind: 'view', questionId: item.id });
  }

  async function onSave() {
    if (!dialog || dialog.kind === 'view') return;
    const error = validateDraft(draft, kind);
    if (error) {
      toast.error(error);
      return;
    }
    setSaving(true);
    try {
      const id = await resolveBankId();
      if (!id) return;
      const payload = draftToPayloadForKind(draft, kind);
      if (dialog.kind === 'add') {
        await addBankQuestion(id, payload);
        toast.success('Question added.');
      } else {
        await updateBankQuestion(id, dialog.questionId, payload);
        toast.success('Question updated.');
      }
      await reload(id);
      setDialog(null);
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'Could not save question.');
    } finally {
      setSaving(false);
    }
  }

  async function setOneActive(item: BankQuestionItem, isActive: boolean) {
    if (readOnly || !bankId) return;
    const ok = await confirm({
      title: isActive ? 'Activate this question?' : 'Deactivate this question?',
      description: isActive
        ? 'It will appear in new attempts again.'
        : 'It will no longer appear in new attempts.',
      confirmLabel: isActive ? 'Activate' : 'Deactivate',
      destructive: !isActive,
    });
    if (!ok) return;
    setSaving(true);
    try {
      await updateBankQuestion(bankId, item.id, { isActive });
      toast.success(isActive ? 'Question activated.' : 'Question deactivated.');
      await reload(bankId);
    } catch (err) {
      toast.error(
        err instanceof ApiError
          ? err.message
          : isActive
            ? 'Could not activate question.'
            : 'Could not deactivate question.',
      );
    } finally {
      setSaving(false);
    }
  }

  async function changeSelectedStatus(kind: 'activate' | 'deactivate') {
    if (!bankId || readOnly || bulkAction) return;
    const activating = kind === 'activate';
    const ids = activating ? inactiveIds : activeIds;
    if (ids.length === 0) return;
    const ok = await confirm({
      title:
        ids.length === 1
          ? activating
            ? 'Activate 1 question?'
            : 'Deactivate 1 question?'
          : activating
            ? `Activate ${ids.length} questions?`
            : `Deactivate ${ids.length} questions?`,
      description: activating
        ? 'They will appear in new attempts again.'
        : 'They will no longer appear in new attempts.',
      confirmLabel: activating ? 'Activate' : 'Deactivate',
      destructive: !activating,
    });
    if (!ok) return;
    setBulkAction(kind);
    try {
      const result = await setBankQuestionsActive(bankId, ids, activating);
      toast.success(
        result.updated === 1
          ? activating
            ? 'Question activated.'
            : 'Question deactivated.'
          : activating
            ? `${result.updated} questions activated.`
            : `${result.updated} questions deactivated.`,
      );
      await reload(bankId);
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'Could not update questions.');
    } finally {
      setBulkAction(null);
    }
  }

  async function removeOne(item: BankQuestionItem) {
    if (readOnly || !bankId) return;
    const password = await confirmSensitiveDelete(confirm, {
      title: 'Delete this question?',
      description:
        'Permanently removes the question from this bank. Questions with attempt responses cannot be deleted — deactivate them instead.',
      confirmLabel: 'Delete question',
    });
    if (!password) return;
    setSaving(true);
    try {
      await deleteBankQuestion(bankId, item.id, password);
      toast.success('Question deleted.');
      setSelected((prev) => {
        if (!prev.has(item.id)) return prev;
        const next = new Set(prev);
        next.delete(item.id);
        return next;
      });
      await reload(bankId);
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'Could not delete question.');
    } finally {
      setSaving(false);
    }
  }

  async function removeSelected() {
    if (!bankId || readOnly || bulkAction || selected.size === 0) return;
    const ids = [...selected];
    const password = await confirmSensitiveDelete(confirm, {
      title: ids.length === 1 ? 'Delete 1 question?' : `Delete ${ids.length} questions?`,
      description:
        'Permanently removes the selected questions from this bank. If any have attempt responses, none are deleted — deactivate those instead.',
      confirmLabel: ids.length === 1 ? 'Delete question' : 'Delete questions',
    });
    if (!password) return;
    setBulkAction('delete');
    try {
      const result = await deleteBankQuestions(bankId, ids, password);
      toast.success(
        result.deleted === 1 ? 'Question deleted.' : `${result.deleted} questions deleted.`,
      );
      setSelected(new Set());
      await reload(bankId);
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'Could not delete questions.');
      await reload(bankId);
    } finally {
      setBulkAction(null);
    }
  }

  async function onImportFile(file: File | undefined) {
    if (!file || readOnly) return;
    setImporting(true);
    try {
      const id = await resolveBankId();
      if (!id) return;
      const result = await importBankQuestions(id, file);
      if (result.updates && result.updates.length > 0) {
        setPendingUpdates({
          created: result.created,
          updates: result.updates,
          issues: result.issues.map((issue) => issue.message),
        });
      } else {
        setImportResult(
          importResultFromCounts(
            result.created,
            result.issues.map((issue) => issue.message),
            'question',
          ),
        );
      }
      if (result.created > 0) await reload(id);
    } catch (err) {
      setImportResult(importResultFromError(err));
    } finally {
      setImporting(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  }

  async function onSample() {
    const id = await resolveBankId();
    if (!id) return;
    try {
      await downloadBankQuestionsSample(id);
      toast.success('Sample Excel downloaded.');
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'Could not download the sample.');
    }
  }

  async function onExport() {
    if (!bankId || questions.length === 0) return;
    try {
      await exportBankQuestions(bankId, 'xlsx');
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'Could not export questions.');
    }
  }

  const activeCount = questions.filter((item) => isQuestionActive(item)).length;
  const questionSummary = loading
    ? 'Loading questions…'
    : `${questions.length} question${questions.length === 1 ? '' : 's'} (${activeCount} active)`;

  return (
    <>
      <Card>
        <CardHeader className={showQuestions ? 'border-b border-border/70' : undefined}>
          <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
            {collapsible ? (
              <Button
                type="button"
                variant="ghost"
                className="w-full min-w-0 justify-start gap-3 px-2 text-left whitespace-nowrap sm:flex-1"
                aria-expanded={showQuestions}
                aria-controls={showQuestions ? questionsPanelId : undefined}
                onClick={() => setQuestionsOpen((open) => !open)}
              >
                <ChevronDownIcon
                  aria-hidden
                  className={cn(
                    'size-4 shrink-0 transition-transform motion-reduce:transition-none',
                    showQuestions && 'rotate-180',
                  )}
                />
                <span className="min-w-0 flex-1 truncate">
                  <span className="font-medium text-foreground">Questions</span>
                  <span className="font-normal text-muted-foreground">{` · ${questionSummary}`}</span>
                </span>
              </Button>
            ) : (
              <div>
                <CardTitle>Questions</CardTitle>
                <CardDescription>
                  {questionSummary}. MCQ has one correct option. MSQ shows “Select all that apply.”
                </CardDescription>
              </div>
            )}
            <div className="flex flex-wrap gap-2">
              <input
                ref={fileInputRef}
                type="file"
                accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
                className="sr-only"
                aria-label="Import questions file"
                onChange={(event) => void onImportFile(event.target.files?.[0])}
              />
              {!readOnly ? (
                <>
                  <Button
                    type="button"
                    variant="outline"
                    disabled={importing}
                    onClick={() => void onSample()}
                  >
                    <FileSpreadsheetIcon data-icon="inline-start" />
                    Sample Excel
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    disabled={importing || saving}
                    onClick={() => fileInputRef.current?.click()}
                  >
                    <UploadIcon data-icon="inline-start" />
                    {importing ? 'Importing…' : 'Import'}
                  </Button>
                </>
              ) : null}
              <Button
                type="button"
                variant="outline"
                disabled={!bankId || questions.length === 0}
                onClick={() => void onExport()}
              >
                <DownloadIcon data-icon="inline-start" />
                Export
              </Button>
              {!readOnly ? (
                <Button type="button" disabled={saving} onClick={openAdd}>
                  <PlusIcon data-icon="inline-start" />
                  Add question
                </Button>
              ) : null}
            </div>
          </div>
        </CardHeader>
        {showQuestions ? (
          <CardContent id={questionsPanelId} className="flex flex-col gap-4 pt-5">
            {collapsible ? (
              <p className="text-sm text-muted-foreground">
                MCQ has one correct option. MSQ shows “Select all that apply.”
              </p>
            ) : null}
            {questions.length === 0 && !loading ? (
              <p className="text-sm text-muted-foreground">
                No questions yet. Add one here, or import a spreadsheet.
              </p>
            ) : (
              <>
                <Toolbar
                  filters={filters}
                  searchPlaceholder="Search questions"
                  searchValue={search}
                  onSearchChange={setSearch}
                  actions={
                    !readOnly && selected.size > 0 ? (
                      <div className="flex flex-wrap gap-2">
                        {inactiveIds.length > 0 ? (
                          <Button
                            type="button"
                            variant="outline"
                            disabled={Boolean(bulkAction)}
                            onClick={() => void changeSelectedStatus('activate')}
                          >
                            Activate{inactiveIds.length > 1 ? ` (${inactiveIds.length})` : ''}
                          </Button>
                        ) : null}
                        {activeIds.length > 0 ? (
                          <Button
                            type="button"
                            variant="outline"
                            disabled={Boolean(bulkAction)}
                            onClick={() => void changeSelectedStatus('deactivate')}
                          >
                            Deactivate{activeIds.length > 1 ? ` (${activeIds.length})` : ''}
                          </Button>
                        ) : null}
                        <Button
                          type="button"
                          variant="destructive"
                          disabled={Boolean(bulkAction)}
                          onClick={() => void removeSelected()}
                        >
                          Delete{selected.size > 1 ? ` (${selected.size})` : ''}
                        </Button>
                      </div>
                    ) : undefined
                  }
                />
                {filteredQuestions.length === 0 ? (
                  <p className="text-sm text-muted-foreground">
                    No questions match this status filter.
                  </p>
                ) : (
                  <div className="overflow-x-auto rounded-lg border border-border">
                    <Table>
                      <TableHeader>
                        <TableRow>
                          {!readOnly ? (
                            <TableHead className="w-10">
                              <Checkbox
                                checked={
                                  allFilteredSelected
                                    ? true
                                    : someFilteredSelected
                                      ? 'indeterminate'
                                      : false
                                }
                                onCheckedChange={(value) => {
                                  const checked = value === true;
                                  setSelected((prev) => {
                                    const next = new Set(prev);
                                    for (const id of filteredIds) {
                                      if (checked) next.add(id);
                                      else next.delete(id);
                                    }
                                    return next;
                                  });
                                }}
                                aria-label="Select all questions on this list"
                              />
                            </TableHead>
                          ) : null}
                          <TableHead>Question</TableHead>
                          <TableHead>Type</TableHead>
                          <TableHead>Points</TableHead>
                          <TableHead>Status</TableHead>
                          <TableHead className="w-12">
                            <span className="sr-only">Actions</span>
                          </TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {pageRows.map((item) => {
                          const active = isQuestionActive(item);
                          return (
                            <TableRow key={item.id}>
                              {!readOnly ? (
                                <TableCell>
                                  <Checkbox
                                    checked={selected.has(item.id)}
                                    onCheckedChange={(value) => {
                                      const checked = value === true;
                                      setSelected((prev) => {
                                        const next = new Set(prev);
                                        if (checked) next.add(item.id);
                                        else next.delete(item.id);
                                        return next;
                                      });
                                    }}
                                    aria-label={`Select question ${item.code || item.id}`}
                                  />
                                </TableCell>
                              ) : null}
                              <TableCell className="max-w-md">
                                <span className="line-clamp-2 font-medium">
                                  {item.question.trim() || '(Image question)'}
                                </span>
                                {item.type === 'multiple_mcq' ? (
                                  <span className="mt-1 block text-sm text-muted-foreground">
                                    Select all that apply.
                                  </span>
                                ) : null}
                              </TableCell>
                              <TableCell className="whitespace-nowrap">
                                {bankQuestionTypeLabel(item.type)}
                              </TableCell>
                              <TableCell>{item.points}</TableCell>
                              <TableCell>
                                <AccountStatusPill value={active ? 'Active' : 'Inactive'} />
                              </TableCell>
                              <TableCell>
                                {readOnly ? (
                                  <RowActions view={{ onClick: () => openView(item) }} />
                                ) : (
                                  <RowActions
                                    edit={{ onClick: () => openEdit(item) }}
                                    activate={
                                      active
                                        ? undefined
                                        : { onClick: () => void setOneActive(item, true) }
                                    }
                                    deactivate={
                                      active
                                        ? { onClick: () => void setOneActive(item, false) }
                                        : undefined
                                    }
                                    remove={{ onClick: () => void removeOne(item) }}
                                  />
                                )}
                              </TableCell>
                            </TableRow>
                          );
                        })}
                      </TableBody>
                    </Table>
                  </div>
                )}
                <div className="flex flex-col gap-3 border-t pt-4 sm:flex-row sm:items-center sm:justify-between">
                  <p className="text-sm text-muted-foreground">
                    Showing {filteredQuestions.length === 0 ? 0 : start + 1} to {end} of{' '}
                    {filteredQuestions.length} questions
                  </p>
                  <div className="flex flex-nowrap items-center justify-between gap-2 sm:justify-end">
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
                        size="sm"
                        disabled={safePage <= 1}
                        onClick={() => setPage(safePage - 1)}
                      >
                        Previous
                      </Button>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        disabled={safePage >= pageCount}
                        onClick={() => setPage(safePage + 1)}
                      >
                        Next
                      </Button>
                    </div>
                  </div>
                </div>
              </>
            )}
          </CardContent>
        ) : null}
        {dialog ? (
          <BankQuestionDialog
            open
            mode={dialog.kind}
            draft={draft}
            saving={saving}
            kind={kind}
            onOpenChange={(open) => {
              if (!open) setDialog(null);
            }}
            onDraftChange={setDraft}
            onSave={() => void onSave()}
          />
        ) : null}
      </Card>
      <ImportResultDialog
        result={importResult}
        onOpenChange={(open) => {
          if (!open) setImportResult(null);
        }}
      />
      <QuestionImportUpdatesDialog
        created={pendingUpdates?.created ?? 0}
        updates={pendingUpdates?.updates ?? null}
        onUpdated={async () => {
          if (bankId) await reload(bankId);
        }}
        onOpenChange={(open) => {
          if (open) return;
          const pending = pendingUpdates;
          setPendingUpdates(null);
          if (pending && pending.issues.length > 0) {
            setImportResult(importResultFromCounts(pending.created, pending.issues, 'question'));
          }
        }}
      />
    </>
  );
}
