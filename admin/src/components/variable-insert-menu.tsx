import { BracesIcon } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { tokenMarkup } from '@/lib/email-variables';

export function VariableInsertMenu({
  groups,
  disabled = false,
  onInsert,
}: {
  groups: { id: string; label: string; items: { key: string; label: string }[] }[];
  disabled?: boolean;
  onInsert: (token: string) => void;
}) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button type="button" size="sm" variant="outline" disabled={disabled}>
          <BracesIcon data-icon="inline-start" />
          Insert variable
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="max-h-80 w-64 overflow-y-auto">
        {groups.map((group, index) => (
          <DropdownMenuGroup key={group.id}>
            {index > 0 ? <DropdownMenuSeparator /> : null}
            <DropdownMenuLabel>{group.label}</DropdownMenuLabel>
            {group.items.map((item) => (
              <DropdownMenuItem
                key={`${group.id}-${item.key}`}
                onSelect={() => onInsert(tokenMarkup(item.key))}
              >
                <span className="min-w-0 flex-1 truncate">{item.label}</span>
                <span className="ml-2 shrink-0 font-mono text-xs text-muted-foreground">
                  {tokenMarkup(item.key)}
                </span>
              </DropdownMenuItem>
            ))}
          </DropdownMenuGroup>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
