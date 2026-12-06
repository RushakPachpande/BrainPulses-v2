import { Button } from '@/components/ui/button';
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';

export function RoundSwitcher({
  rounds,
  roundId,
  onChange,
}: {
  rounds: { id: string; name: string }[];
  roundId: string;
  onChange: (roundId: string) => void;
}) {
  if (rounds.length <= 1) return null;
  return (
    <div className="flex flex-col gap-2">
      <p className="text-sm font-medium">Round</p>
      <div className="md:hidden">
        <Select value={roundId} onValueChange={onChange}>
          <SelectTrigger aria-label="Round">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectGroup>
              {rounds.map((round) => (
                <SelectItem key={round.id} value={round.id}>
                  {round.name}
                </SelectItem>
              ))}
            </SelectGroup>
          </SelectContent>
        </Select>
      </div>
      <div className="hidden flex-wrap gap-2 md:flex" role="group" aria-label="Rounds">
        {rounds.map((round) => {
          const current = round.id === roundId;
          return (
            <Button
              key={round.id}
              type="button"
              variant={current ? 'default' : 'outline'}
              aria-current={current ? 'page' : undefined}
              onClick={() => onChange(round.id)}
            >
              {round.name}
            </Button>
          );
        })}
      </div>
    </div>
  );
}
