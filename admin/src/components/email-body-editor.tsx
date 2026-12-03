import { useEffect, useRef } from 'react';
import { EditorContent, useEditor } from '@tiptap/react';
import StarterKit from '@tiptap/starter-kit';
import Image from '@tiptap/extension-image';
import Link from '@tiptap/extension-link';
import { BoldIcon, ImageIcon, ItalicIcon, LinkIcon, ListIcon, ListOrderedIcon } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { ApiError } from '@/lib/api-client';
import { showStoredEmailImages } from '@/components/email-body-images';
import { uploadEmailImage } from '@/services/email-accounts';

const EmailImage = Image.extend({
  addAttributes() {
    return {
      ...this.parent?.(),
      'data-file-id': {
        default: null,
        parseHTML: (element) => element.getAttribute('data-file-id'),
        renderHTML: (attributes) =>
          attributes['data-file-id'] ? { 'data-file-id': attributes['data-file-id'] } : {},
      },
    };
  },
});

const PLACEHOLDERS = [
  'name',
  'first_name',
  'registration_id',
  'login_link',
  'quiz_names',
  'form_name',
] as const;

export function EmailBodyEditor({
  id,
  value,
  disabled = false,
  onChange,
}: {
  id?: string;
  value: string;
  disabled?: boolean;
  onChange: (html: string) => void;
}) {
  const fileRef = useRef<HTMLInputElement>(null);
  const editor = useEditor({
    extensions: [
      StarterKit.configure({
        heading: { levels: [2, 3] },
        code: false,
        codeBlock: false,
        blockquote: false,
        horizontalRule: false,
        strike: false,
      }),
      Link.configure({ openOnClick: false, autolink: false }),
      EmailImage.configure({ inline: false, allowBase64: false }),
    ],
    content: value || '',
    editable: !disabled,
    immediatelyRender: false,
    editorProps: {
      attributes: {
        id: id ?? '',
        class:
          'rich-text-editor-content min-h-32 max-h-64 overflow-y-auto px-3 py-2 text-sm outline-none',
        'aria-label': 'Email body',
      },
    },
    onUpdate: ({ editor: current }) => onChange(current.getHTML()),
  });

  useEffect(() => {
    if (!editor) return;
    editor.setEditable(!disabled);
  }, [disabled, editor]);

  useEffect(() => {
    if (!editor) return;
    if (editor.getHTML() === (value || '<p></p>') || editor.getHTML() === value) return;
    editor.commands.setContent(value || '', { emitUpdate: false });
    showStoredEmailImages(editor.view.dom);
  }, [editor, value]);

  if (!editor) return null;

  return (
    <div className="overflow-hidden rounded-lg border border-input bg-background">
      <div
        className="flex flex-wrap items-center gap-1 border-b border-border bg-muted/40 p-1.5"
        role="toolbar"
        aria-label="Email formatting"
      >
        <Button
          type="button"
          size="icon"
          variant={editor.isActive('bold') ? 'secondary' : 'ghost'}
          aria-label="Bold"
          disabled={disabled}
          onClick={() => editor.chain().focus().toggleBold().run()}
        >
          <BoldIcon />
        </Button>
        <Button
          type="button"
          size="icon"
          variant={editor.isActive('italic') ? 'secondary' : 'ghost'}
          aria-label="Italic"
          disabled={disabled}
          onClick={() => editor.chain().focus().toggleItalic().run()}
        >
          <ItalicIcon />
        </Button>
        <Button
          type="button"
          size="icon"
          variant={editor.isActive('bulletList') ? 'secondary' : 'ghost'}
          aria-label="Bullet list"
          disabled={disabled}
          onClick={() => editor.chain().focus().toggleBulletList().run()}
        >
          <ListIcon />
        </Button>
        <Button
          type="button"
          size="icon"
          variant={editor.isActive('orderedList') ? 'secondary' : 'ghost'}
          aria-label="Numbered list"
          disabled={disabled}
          onClick={() => editor.chain().focus().toggleOrderedList().run()}
        >
          <ListOrderedIcon />
        </Button>
        <Button
          type="button"
          size="icon"
          variant="ghost"
          aria-label="Insert link"
          disabled={disabled}
          onClick={() => {
            const previous = editor.getAttributes('link').href as string | undefined;
            const href = window.prompt('Link address', previous ?? 'https://');
            if (!href) return;
            editor.chain().focus().extendMarkRange('link').setLink({ href }).run();
          }}
        >
          <LinkIcon />
        </Button>
        <Button
          type="button"
          size="icon"
          variant="ghost"
          aria-label="Insert image"
          disabled={disabled}
          onClick={() => fileRef.current?.click()}
        >
          <ImageIcon />
        </Button>
        <input
          ref={fileRef}
          type="file"
          accept="image/png,image/jpeg,image/webp,image/gif"
          className="sr-only"
          onChange={(event) => {
            const file = event.target.files?.[0];
            event.target.value = '';
            if (!file) return;
            void uploadEmailImage(file)
              .then((fileId) => {
                editor
                  .chain()
                  .focus()
                  .insertContent({
                    type: 'image',
                    attrs: { 'data-file-id': fileId, alt: file.name, src: '' },
                  })
                  .run();
                showStoredEmailImages(editor.view.dom);
              })
              .catch((err: unknown) => {
                window.alert(err instanceof ApiError ? err.message : 'Could not upload the image.');
              });
          }}
        />
      </div>
      <EditorContent editor={editor} className={cn(disabled && 'opacity-60')} />
      <div className="flex flex-wrap gap-1 border-t border-border p-2">
        {PLACEHOLDERS.map((name) => (
          <Button
            key={name}
            type="button"
            size="sm"
            variant="outline"
            disabled={disabled}
            onClick={() => editor.chain().focus().insertContent(`{${name}}`).run()}
          >
            {`{${name}}`}
          </Button>
        ))}
      </div>
    </div>
  );
}
