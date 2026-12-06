import { ToggleRow } from '@/components/toggle-row';
import { FieldDescription, FieldLabel } from '@/components/ui/field';
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';

export type OnExit = 'keep_timer' | 'discard_attempt';

export function ExitBehaviorField({
  id,
  value,
  discardUsesAttempt,
  disabled,
  onChange,
  onDiscardUsesAttemptChange,
}: {
  id: string;
  value: OnExit;
  discardUsesAttempt: boolean;
  disabled?: boolean;
  onChange: (value: OnExit) => void;
  onDiscardUsesAttemptChange: (value: boolean) => void;
}) {
  return (
    <div className="flex flex-col gap-3 p-3.5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0">
          <FieldLabel htmlFor={id}>If the participant exits or goes back</FieldLabel>
          <FieldDescription id={`${id}-hint`}>
            Exit and Back ask first, then follow this choice. Refresh and closing the tab always
            keep the timer running.
          </FieldDescription>
        </div>
        <Select
          value={value}
          disabled={disabled}
          onValueChange={(next) => onChange(next as OnExit)}
        >
          <SelectTrigger id={id} className="w-full sm:w-72" aria-describedby={`${id}-hint`}>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectGroup>
              <SelectItem value="keep_timer">Keep the timer running</SelectItem>
              <SelectItem value="discard_attempt">
                Discard the attempt and start a new one
              </SelectItem>
            </SelectGroup>
          </SelectContent>
        </Select>
      </div>
      {value === 'discard_attempt' ? (
        <ToggleRow
          label="Use an attempt when they leave"
          hint={
            discardUsesAttempt
              ? 'Leaving uses one attempt. If this was their last attempt, they cannot start again.'
              : 'Leaving discards their answers and gives the attempt back, as if it never started.'
          }
          checked={discardUsesAttempt}
          disabled={disabled}
          onCheckedChange={onDiscardUsesAttemptChange}
        />
      ) : null}
    </div>
  );
}
