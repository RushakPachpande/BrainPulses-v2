import { useState } from 'react';
import { confirmSensitiveDelete, useConfirm } from '@/components/use-confirm';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Label } from '@/components/ui/label';
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group';
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { ApiError } from '@/lib/api-client';
import { deleteAttempt } from '@/services';
import { formatMarks } from '@/pages/quiz-report-format';
import { toast } from 'sonner';

export type DeletableAttempt = {
  id: string;
  number: number;
  score: number | null;
  attemptStatus: 'completed' | 'in_progress';
};

function attemptLine(attempt: DeletableAttempt) {
  const status = attempt.attemptStatus === 'in_progress' ? 'In progress' : 'Completed';
  const score = attempt.score == null ? 'no score' : formatMarks(attempt.score);
  return `Attempt ${attempt.number} · ${status} · ${score}`;
}

export function useDeleteAttempts(options: {
  scopeName: string;
  /** Assessment deletes stay on this round. Quizzes have no other rounds. */
  keepsOtherRounds: boolean;
  onDeleted: () => Promise<void> | void;
}) {
  const confirm = useConfirm();
  const [choice, setChoice] = useState<{
    participantName: string;
    attempts: DeletableAttempt[];
  } | null>(null);
  const [mode, setMode] = useState<'round' | 'one'>('round');
  const [attemptId, setAttemptId] = useState('');

  async function confirmDelete(
    participantName: string,
    attempts: DeletableAttempt[],
    scope: 'one' | 'round',
    selectedId: string,
  ) {
    const selected = attempts.find((attempt) => attempt.id === selectedId) ?? attempts[0];
    if (!selected) return;
    const otherRounds = options.keepsOtherRounds ? ' Other rounds are not affected.' : '';
    const password = await confirmSensitiveDelete(confirm, {
      title:
        scope === 'round'
          ? `Delete all attempts for ${participantName}?`
          : `Delete attempt ${selected.number} for ${participantName}?`,
      description:
        scope === 'round'
          ? `Removes every attempt ${participantName} has on ${options.scopeName} (${attempts.length} stored). The registration stays.${otherRounds} This cannot be undone.`
          : `Removes ${attemptLine(selected)} on ${options.scopeName}. Other attempts on ${options.scopeName} stay. The registration stays.${otherRounds} This cannot be undone.`,
      confirmLabel: scope === 'round' ? 'Delete all attempts' : 'Delete attempt',
    });
    if (!password) return;
    try {
      await deleteAttempt(selected.id, password, scope);
      toast.success(scope === 'round' ? 'Attempts deleted.' : 'Attempt deleted.');
      await options.onDeleted();
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'Could not delete the attempt.');
    }
  }

  async function requestDelete(input: {
    participantName: string;
    attempts: DeletableAttempt[];
    preset?: 'one' | 'round';
    attemptId?: string;
  }) {
    const attempts = input.attempts.filter((attempt) => attempt.id);
    if (attempts.length === 0) return;
    if (input.preset === 'one') {
      const id = input.attemptId ?? attempts[0]?.id;
      if (!id) return;
      await confirmDelete(input.participantName, attempts, 'one', id);
      return;
    }
    if (input.preset === 'round' || attempts.length === 1) {
      await confirmDelete(
        input.participantName,
        attempts,
        attempts.length === 1 ? 'one' : 'round',
        input.attemptId ?? attempts[0]!.id,
      );
      return;
    }
    setMode('round');
    setAttemptId(attempts[0]!.id);
    setChoice({ participantName: input.participantName, attempts });
  }

  async function confirmChoice() {
    if (!choice) return;
    const current = choice;
    setChoice(null);
    await confirmDelete(
      current.participantName,
      current.attempts,
      mode,
      mode === 'one' ? attemptId : (current.attempts[0]?.id ?? ''),
    );
  }

  const dialog = (
    <Dialog
      open={choice != null}
      onOpenChange={(open) => {
        if (!open) setChoice(null);
      }}
    >
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Delete attempts for {choice?.participantName}?</DialogTitle>
          <DialogDescription>
            Choose whether to clear every attempt on {options.scopeName}, or one numbered attempt.
            The registration stays.
            {options.keepsOtherRounds ? ' Other rounds are not affected.' : ''} This cannot be
            undone.
          </DialogDescription>
        </DialogHeader>
        {choice ? (
          <RadioGroup
            value={mode}
            onValueChange={(value) => setMode(value === 'one' ? 'one' : 'round')}
            className="flex flex-col gap-3"
          >
            <div className="flex items-start gap-2">
              <RadioGroupItem value="round" id="delete-attempts-all" />
              <Label htmlFor="delete-attempts-all" className="font-normal">
                All attempts on this {options.keepsOtherRounds ? 'round' : 'quiz'} (
                {choice.attempts.length} stored)
              </Label>
            </div>
            <div className="flex flex-col gap-2">
              <div className="flex items-start gap-2">
                <RadioGroupItem value="one" id="delete-attempts-one" />
                <Label htmlFor="delete-attempts-one" className="font-normal">
                  One attempt
                </Label>
              </div>
              <Select value={attemptId} onValueChange={setAttemptId} disabled={mode !== 'one'}>
                <SelectTrigger aria-label="Attempt to delete" className="ml-6 w-auto">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectGroup>
                    {choice.attempts.map((attempt) => (
                      <SelectItem key={attempt.id} value={attempt.id}>
                        {attemptLine(attempt)}
                      </SelectItem>
                    ))}
                  </SelectGroup>
                </SelectContent>
              </Select>
            </div>
          </RadioGroup>
        ) : null}
        <DialogFooter>
          <Button type="button" variant="outline" onClick={() => setChoice(null)}>
            Cancel
          </Button>
          <Button type="button" variant="destructive" onClick={() => void confirmChoice()}>
            Continue
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );

  return { requestDelete, dialog };
}
