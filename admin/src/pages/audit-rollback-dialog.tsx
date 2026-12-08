import { useState } from 'react';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';

export function AuditRollbackDialog({
  open,
  error,
  busy,
  onOpenChange,
  onConfirm,
}: {
  open: boolean;
  error: string;
  busy: boolean;
  onOpenChange: (open: boolean) => void;
  onConfirm: (confirmation: string) => void;
}) {
  const [confirmation, setConfirmation] = useState('');
  const [locked, setLocked] = useState(true);

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) {
          setConfirmation('');
          setLocked(true);
        }
        onOpenChange(next);
      }}
    >
      <DialogContent
        onOpenAutoFocus={(event) => {
          event.preventDefault();
        }}
      >
        <DialogHeader>
          <DialogTitle>Roll back this change</DialogTitle>
          <DialogDescription>
            Type your current password. The browser will not fill it in for you.
          </DialogDescription>
        </DialogHeader>
        <form
          autoComplete="off"
          onSubmit={(event) => {
            event.preventDefault();
            onConfirm(confirmation);
          }}
        >
          <Label htmlFor="audit-rollback-confirmation">Password</Label>
          <Input
            id="audit-rollback-confirmation"
            className="mt-2"
            name="audit-rollback-confirmation"
            type="password"
            autoComplete="off"
            autoCorrect="off"
            spellCheck={false}
            readOnly={locked}
            value={confirmation}
            aria-invalid={Boolean(error) || undefined}
            onFocus={() => setLocked(false)}
            onChange={(event) => setConfirmation(event.target.value)}
          />
          {error ? (
            <p className="mt-2 text-sm font-medium text-destructive" role="alert">
              {error}
            </p>
          ) : null}
          <DialogFooter className="mt-4">
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={busy}>
              {busy ? 'Rolling back…' : 'Roll back'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
