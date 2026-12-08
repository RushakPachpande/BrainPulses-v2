import type { LucideIcon } from 'lucide-react';
import { Link } from 'react-router';
import {
  BanIcon,
  BarChart3Icon,
  CheckCircle2Icon,
  EllipsisIcon,
  EyeIcon,
  FileXIcon,
  KeyRoundIcon,
  PencilIcon,
  TrashIcon,
  UserXIcon,
} from 'lucide-react';
import { suppressRecordOpen } from '@/components/record-open';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { cn } from '@/lib/utils';

type RowActionTarget = {
  to?: string;
  onClick?: () => void;
};

type ActionTone = 'default' | 'destructive' | 'destructiveOutline';

type RowActionExtra = {
  label: string;
  icon: LucideIcon;
  to?: string;
  onClick?: () => void;
  tone?: ActionTone;
  /** `before` sits ahead of View. The default is after the standard actions. */
  place?: 'before' | 'after';
};

type RowActionItem = {
  label: string;
  icon: LucideIcon;
  target: RowActionTarget;
  tone: ActionTone;
};

function isDestructive(tone: ActionTone) {
  return tone !== 'default';
}

function ActionButton({
  label,
  icon: Icon,
  target,
  tone = 'default',
  iconsOnly,
  quiet,
}: {
  label: string;
  icon: LucideIcon;
  target: RowActionTarget;
  tone?: ActionTone;
  iconsOnly?: boolean;
  quiet?: boolean;
}) {
  const variant = tone === 'destructive' ? 'destructive' : quiet ? 'ghost' : 'outline';
  const toneClass =
    tone === 'destructiveOutline'
      ? 'border-destructive/40 text-destructive hover:bg-destructive/10 hover:text-destructive dark:border-destructive/50 dark:hover:bg-destructive/20'
      : undefined;
  const widthClass = iconsOnly || quiet ? undefined : 'w-full sm:w-auto';
  const button = target.to ? (
    <Button
      asChild
      variant={variant}
      size={iconsOnly ? 'icon' : 'default'}
      className={cn(widthClass, toneClass)}
      aria-label={label}
    >
      <Link to={target.to} onClick={target.onClick}>
        <Icon data-icon={iconsOnly ? undefined : 'inline-start'} aria-hidden="true" />
        {iconsOnly ? null : label}
      </Link>
    </Button>
  ) : (
    <Button
      type="button"
      variant={variant}
      size={iconsOnly ? 'icon' : 'default'}
      className={cn(widthClass, toneClass)}
      aria-label={iconsOnly ? label : undefined}
      onClick={target.onClick}
    >
      <Icon data-icon={iconsOnly ? undefined : 'inline-start'} aria-hidden="true" />
      {iconsOnly ? null : label}
    </Button>
  );
  if (!iconsOnly) return button;
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <span className="inline-flex">{button}</span>
      </TooltipTrigger>
      <TooltipContent>{label}</TooltipContent>
    </Tooltip>
  );
}

function ActionMenuItem({ item }: { item: RowActionItem }) {
  const Icon = item.icon;
  const variant = isDestructive(item.tone) ? 'destructive' : 'default';
  if (item.target.to) {
    return (
      <DropdownMenuItem asChild variant={variant} className="min-h-11">
        <Link to={item.target.to} onPointerDown={suppressRecordOpen} onClick={item.target.onClick}>
          <Icon aria-hidden="true" />
          {item.label}
        </Link>
      </DropdownMenuItem>
    );
  }
  return (
    <DropdownMenuItem
      variant={variant}
      className="min-h-11"
      onPointerDown={suppressRecordOpen}
      onSelect={() => item.target.onClick?.()}
    >
      <Icon aria-hidden="true" />
      {item.label}
    </DropdownMenuItem>
  );
}

function ActionMenu({ items }: { items: RowActionItem[] }) {
  const regular = items.filter((item) => !isDestructive(item.tone));
  const destructive = items.filter((item) => isDestructive(item.tone));
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button type="button" variant="outline" size="icon" aria-label="Actions">
          <EllipsisIcon aria-hidden="true" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-auto min-w-48">
        {regular.map((item) => (
          <ActionMenuItem key={item.label} item={item} />
        ))}
        {regular.length > 0 && destructive.length > 0 ? <DropdownMenuSeparator /> : null}
        {destructive.map((item) => (
          <ActionMenuItem key={item.label} item={item} />
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

export function RowActions({
  view,
  edit,
  report,
  resetPassword,
  activate,
  deactivate,
  removeRegistration,
  remove,
  extra,
  iconsOnly = false,
  bare = false,
  presentation = 'buttons',
}: {
  view?: RowActionTarget;
  edit?: RowActionTarget;
  report?: { to: string };
  resetPassword?: { onClick: () => void };
  activate?: { onClick: () => void };
  deactivate?: { onClick: () => void };
  removeRegistration?: { onClick: () => void };
  remove?: { label?: string; onClick: () => void };
  /** Page-specific actions, such as Copy link, kept in the same control. */
  extra?: RowActionExtra[];
  /** Narrow panels: icon + tooltip. Wide tables keep the text label. */
  iconsOnly?: boolean;
  /**
   * Skip the layout wrapper so a parent can place these buttons beside others.
   * Record cards count every sibling when the last action spans the row.
   */
  bare?: boolean;
  /** `menu` is the wide table. `buttons` is the narrow card. */
  presentation?: 'buttons' | 'menu';
}) {
  const removeLabel = remove?.label ?? 'Delete';
  const removeIsAttempt = removeLabel.startsWith('Delete attempt');
  const extras = extra ?? [];
  const items: RowActionItem[] = [
    ...extras
      .filter((item) => item.place === 'before')
      .map((item) => ({
        label: item.label,
        icon: item.icon,
        tone: item.tone ?? 'default',
        target: { to: item.to, onClick: item.onClick },
      })),
    ...(view ? [{ label: 'View', icon: EyeIcon, target: view, tone: 'default' as const }] : []),
    ...(edit ? [{ label: 'Edit', icon: PencilIcon, target: edit, tone: 'default' as const }] : []),
    ...(report
      ? [
          {
            label: 'View report',
            icon: BarChart3Icon,
            target: report,
            tone: 'default' as const,
          },
        ]
      : []),
    ...(resetPassword
      ? [
          {
            label: 'Reset password',
            icon: KeyRoundIcon,
            target: { onClick: resetPassword.onClick },
            tone: 'default' as const,
          },
        ]
      : []),
    ...(activate
      ? [
          {
            label: 'Activate',
            icon: CheckCircle2Icon,
            target: activate,
            tone: 'default' as const,
          },
        ]
      : []),
    ...extras
      .filter((item) => item.place !== 'before')
      .map((item) => ({
        label: item.label,
        icon: item.icon,
        tone: item.tone ?? 'default',
        target: { to: item.to, onClick: item.onClick },
      })),
    ...(deactivate
      ? [
          {
            label: 'Deactivate',
            icon: BanIcon,
            target: deactivate,
            tone: 'destructive' as const,
          },
        ]
      : []),
    ...(removeRegistration
      ? [
          {
            label: 'Delete registration',
            icon: UserXIcon,
            target: removeRegistration,
            tone: 'destructive' as const,
          },
        ]
      : []),
    ...(remove
      ? [
          {
            label: removeLabel,
            icon: removeIsAttempt ? FileXIcon : TrashIcon,
            target: remove,
            tone: (removeIsAttempt ? 'destructiveOutline' : 'destructive') as ActionTone,
          },
        ]
      : []),
  ];

  if (items.length === 0) return null;
  if (presentation === 'menu' && items.length > 1) return <ActionMenu items={items} />;

  const quiet = presentation === 'menu';
  const actions = items.map((item) => (
    <ActionButton
      key={item.label}
      label={item.label}
      icon={item.icon}
      target={item.target}
      tone={item.tone}
      iconsOnly={iconsOnly}
      quiet={quiet}
    />
  ));
  if (bare || quiet) return actions;
  return (
    <div
      data-icons-only={iconsOnly ? '' : undefined}
      className={cn(
        'flex items-center gap-2',
        iconsOnly
          ? 'w-full min-w-0 flex-wrap'
          : 'w-full min-w-0 flex-col sm:w-auto sm:flex-row sm:flex-wrap',
      )}
    >
      {actions}
    </div>
  );
}

export type { RowActionExtra, RowActionTarget };
