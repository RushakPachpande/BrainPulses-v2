import { useRef, useState } from 'react';
import { toast } from 'sonner';
import { downloadQuizReport } from '@/services/quiz-reports';
import { ApiError } from '@/lib/api-client';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { FieldLabel } from '@/components/ui/field';
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';

const QUIZ_ABSENT_HINT =
  'Adds registered participants with no submitted attempt (Not started, and In progress while the quiz is active). Their score columns are left blank.';

export function QuizReportDownloadDialog({
  open,
  onOpenChange,
  query,
  completed,
  registered,
  onDownloadReport = downloadQuizReport,
  absentHint = QUIZ_ABSENT_HINT,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  query: string;
  completed: number;
  registered: number;
  onDownloadReport?: (query: string) => Promise<void>;
  absentHint?: string;
}) {
  const [includeAbsent, setIncludeAbsent] = useState(false);
  const [busy, setBusy] = useState(false);
  const count = includeAbsent ? registered : completed;

  async function onDownload() {
    const params = new URLSearchParams(query);
    params.delete('page');
    params.delete('pageSize');
    params.set('format', 'xlsx');
    params.set('includeAbsent', includeAbsent ? 'true' : 'false');
    setBusy(true);
    try {
      await onDownloadReport(params.toString());
      toast.success('Excel file downloaded');
      onOpenChange(false);
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : "Couldn't create the file. Try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) setIncludeAbsent(false);
        onOpenChange(next);
      }}
    >
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Download report</DialogTitle>
          <DialogDescription>
            Downloads an Excel file for the {count} participants matching your current filters and
            search. Each row is the counted attempt. An assessment file has one sheet per round, and
            a quiz file has one sheet per quiz, with the question text, the answer, the correct
            answer, and the marks.
          </DialogDescription>
        </DialogHeader>
        <label className="flex items-start gap-3 rounded-lg border border-input p-3">
          <Checkbox
            checked={includeAbsent}
            onCheckedChange={(checked) => setIncludeAbsent(checked === true)}
            aria-label="Include participants who haven't appeared"
          />
          <span className="text-sm">
            <span className="font-medium">Include participants who haven&apos;t appeared</span>
            <span className="mt-1 block text-muted-foreground">{absentHint}</span>
          </span>
        </label>
        <DialogFooter>
          <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button type="button" disabled={busy} onClick={() => void onDownload()}>
            Download
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function ImportMarksButton({
  kind,
  options,
  selectedId,
  importFile,
  onImported,
}: {
  kind: 'quiz' | 'assessment';
  options: { id: string; name: string }[];
  selectedId?: string | null;
  importFile: (file: File, activityId: string) => Promise<{ updated: number; unchanged: number }>;
  onImported?: () => void;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [open, setOpen] = useState(false);
  const [activityId, setActivityId] = useState('');
  const [busy, setBusy] = useState(false);
  const label = kind === 'quiz' ? 'Quiz' : 'Assessment';
  const chosen = options.some((option) => option.id === activityId);

  function openDialog() {
    const initial =
      selectedId && options.some((option) => option.id === selectedId) ? selectedId : '';
    setActivityId(initial);
    setOpen(true);
  }

  async function onFile(file: File | undefined) {
    if (!file || !chosen) return;
    setBusy(true);
    try {
      const result = await importFile(file, activityId);
      toast.success(
        result.updated === 0
          ? 'No marks changed'
          : `Updated marks for ${result.updated} ${result.updated === 1 ? 'attempt' : 'attempts'}`,
      );
      onImported?.();
      setOpen(false);
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : "Couldn't import marks. Try again.");
    } finally {
      setBusy(false);
      if (inputRef.current) inputRef.current.value = '';
    }
  }

  return (
    <>
      <Button type="button" variant="outline" disabled={busy} aria-busy={busy} onClick={openDialog}>
        Import marks
      </Button>
      <Dialog
        open={open}
        onOpenChange={(next) => {
          if (busy) return;
          setOpen(next);
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Import marks</DialogTitle>
            <DialogDescription>
              {kind === 'quiz'
                ? 'Choose the quiz these marks belong to. The file is rejected if it contains another quiz.'
                : 'Choose the assessment these marks belong to. The file is rejected if a round is not part of that assessment.'}
            </DialogDescription>
          </DialogHeader>
          <div className="flex flex-col gap-2">
            <FieldLabel htmlFor="import-marks-activity">{label}</FieldLabel>
            <Select
              value={activityId || undefined}
              onValueChange={(next) => {
                if (next) setActivityId(next);
              }}
            >
              <SelectTrigger id="import-marks-activity" className="w-full">
                <SelectValue placeholder={`Choose a ${label.toLowerCase()}`} />
              </SelectTrigger>
              <SelectContent>
                <SelectGroup>
                  {options.map((option) => (
                    <SelectItem key={option.id} value={option.id}>
                      {option.name}
                    </SelectItem>
                  ))}
                </SelectGroup>
              </SelectContent>
            </Select>
          </div>
          <input
            ref={inputRef}
            type="file"
            accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
            className="sr-only"
            aria-label="Import marks workbook"
            disabled={busy || !chosen}
            onChange={(event) => void onFile(event.target.files?.[0])}
          />
          <DialogFooter>
            <Button type="button" variant="outline" disabled={busy} onClick={() => setOpen(false)}>
              Cancel
            </Button>
            <Button
              type="button"
              disabled={busy || !chosen}
              aria-busy={busy}
              onClick={() => inputRef.current?.click()}
            >
              Choose file
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
