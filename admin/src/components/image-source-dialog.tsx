import { useRef, useState } from 'react';
import { toast } from 'sonner';
import { ImageLibraryDialog } from '@/components/image-library-dialog';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { ApiError } from '@/lib/api-client';
import type { ImageLibraryPurpose } from '@/services';

export function ImageSourceDialog({
  open,
  onOpenChange,
  accept,
  libraryPurpose = 'catalog',
  upload,
  onPicked,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  accept: string;
  libraryPurpose?: ImageLibraryPurpose;
  upload: (file: File) => Promise<string>;
  onPicked: (fileId: string, name: string) => void;
}) {
  const fileRef = useRef<HTMLInputElement>(null);
  const [libraryOpen, setLibraryOpen] = useState(false);
  const [busy, setBusy] = useState(false);

  return (
    <>
      <Dialog open={open} onOpenChange={onOpenChange}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Add an image</DialogTitle>
            <DialogDescription>
              Choose one from the library, or upload a new file.
            </DialogDescription>
          </DialogHeader>
          <div className="flex flex-col gap-2 sm:flex-row">
            <Button
              type="button"
              className="flex-1"
              onClick={() => {
                onOpenChange(false);
                setLibraryOpen(true);
              }}
            >
              Library
            </Button>
            <Button
              type="button"
              variant="outline"
              className="flex-1"
              disabled={busy}
              onClick={() => fileRef.current?.click()}
            >
              {busy ? 'Uploading…' : 'Upload'}
            </Button>
          </div>
          <input
            ref={fileRef}
            type="file"
            accept={accept}
            className="sr-only"
            aria-label="Upload image"
            onChange={(event) => {
              const file = event.target.files?.[0];
              event.target.value = '';
              if (!file) return;
              setBusy(true);
              void upload(file)
                .then((fileId) => {
                  onPicked(fileId, file.name);
                  onOpenChange(false);
                })
                .catch((err: unknown) => {
                  toast.error(
                    err instanceof ApiError ? err.message : 'Could not upload the image.',
                  );
                })
                .finally(() => setBusy(false));
            }}
          />
        </DialogContent>
      </Dialog>
      <ImageLibraryDialog
        open={libraryOpen}
        purpose={libraryPurpose}
        onOpenChange={setLibraryOpen}
        onSelect={(fileId) => {
          onPicked(fileId, 'Image');
          setLibraryOpen(false);
        }}
      />
    </>
  );
}
