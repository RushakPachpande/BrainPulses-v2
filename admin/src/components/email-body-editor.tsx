import { useEffect, useMemo, useRef, useState } from 'react';
import { EditorContent, useEditor } from '@tiptap/react';
import StarterKit from '@tiptap/starter-kit';
import Image from '@tiptap/extension-image';
import Link from '@tiptap/extension-link';
import {
  BoldIcon,
  CodeIcon,
  ImageIcon,
  ItalicIcon,
  LinkIcon,
  ListIcon,
  ListOrderedIcon,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { VariableInsertMenu } from '@/components/variable-insert-menu';
import { cn } from '@/lib/utils';
import { ApiError } from '@/lib/api-client';
import { showStoredEmailImages } from '@/components/email-body-images';
import { variableGroupsForFields } from '@/lib/email-variables';
import { insertAtCaret } from '@/lib/insert-at-caret';
import type { FormField } from '@/lib/contest-form';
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

function looksLikeDesignedHtml(html: string) {
  return /<style\b/i.test(html) || /<!DOCTYPE/i.test(html) || /<html\b/i.test(html);
}

export function EmailBodyEditor({
  id,
  value,
  disabled = false,
  fields = [],
  onChange,
}: {
  id?: string;
  value: string;
  disabled?: boolean;
  fields?: FormField[];
  onChange: (html: string) => void;
}) {
  const fileRef = useRef<HTMLInputElement>(null);
  const sourceRef = useRef<HTMLTextAreaElement>(null);
  const [forceSource, setForceSource] = useState(() => looksLikeDesignedHtml(value));
  const designed = forceSource || looksLikeDesignedHtml(value);
  const groups = useMemo(() => variableGroupsForFields(fields), [fields]);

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
    editable: !disabled && !designed,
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
    editor.setEditable(!disabled && !designed);
  }, [disabled, designed, editor]);

  useEffect(() => {
    if (!editor || designed) return;
    if (editor.getHTML() === (value || '<p></p>') || editor.getHTML() === value) return;
    editor.commands.setContent(value || '', { emitUpdate: false });
    showStoredEmailImages(editor.view.dom);
  }, [designed, editor, value]);

  useEffect(() => {
    if (looksLikeDesignedHtml(value)) setForceSource(true);
  }, [value]);

  function insertVariable(token: string) {
    if (designed) {
      const el = sourceRef.current;
      if (el) insertAtCaret(el, token, value, onChange);
      else onChange(`${value}${token}`);
      return;
    }
    editor?.chain().focus().insertContent(token).run();
  }

  return (
    <div className="overflow-hidden rounded-lg border border-input bg-background">
      <div
        className="flex flex-wrap items-center gap-1 border-b border-border bg-muted/40 p-1.5"
        role="toolbar"
        aria-label="Email formatting"
      >
        {!designed ? (
          <>
            <Button
              type="button"
              size="icon"
              variant={editor?.isActive('bold') ? 'secondary' : 'ghost'}
              aria-label="Bold"
              disabled={disabled || !editor}
              onClick={() => editor?.chain().focus().toggleBold().run()}
            >
              <BoldIcon />
            </Button>
            <Button
              type="button"
              size="icon"
              variant={editor?.isActive('italic') ? 'secondary' : 'ghost'}
              aria-label="Italic"
              disabled={disabled || !editor}
              onClick={() => editor?.chain().focus().toggleItalic().run()}
            >
              <ItalicIcon />
            </Button>
            <Button
              type="button"
              size="icon"
              variant={editor?.isActive('bulletList') ? 'secondary' : 'ghost'}
              aria-label="Bullet list"
              disabled={disabled || !editor}
              onClick={() => editor?.chain().focus().toggleBulletList().run()}
            >
              <ListIcon />
            </Button>
            <Button
              type="button"
              size="icon"
              variant={editor?.isActive('orderedList') ? 'secondary' : 'ghost'}
              aria-label="Numbered list"
              disabled={disabled || !editor}
              onClick={() => editor?.chain().focus().toggleOrderedList().run()}
            >
              <ListOrderedIcon />
            </Button>
            <Button
              type="button"
              size="icon"
              variant="ghost"
              aria-label="Insert link"
              disabled={disabled || !editor}
              onClick={() => {
                if (!editor) return;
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
              disabled={disabled || !editor}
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
                if (!file || !editor) return;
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
                    window.alert(
                      err instanceof ApiError ? err.message : 'Could not upload the image.',
                    );
                  });
              }}
            />
          </>
        ) : null}
        <VariableInsertMenu groups={groups} disabled={disabled} onInsert={insertVariable} />
        <Button
          type="button"
          size="sm"
          variant={designed ? 'secondary' : 'ghost'}
          className="sm:ml-auto"
          disabled={disabled}
          onClick={() => setForceSource((current) => !current)}
        >
          <CodeIcon data-icon="inline-start" />
          {designed ? 'HTML source' : 'Edit as HTML'}
        </Button>
      </div>
      {designed ? (
        <textarea
          ref={sourceRef}
          id={id}
          value={value}
          disabled={disabled}
          aria-label="Email HTML source"
          className={cn(
            'min-h-48 max-h-96 w-full resize-y border-0 bg-transparent px-3 py-2 font-mono text-xs outline-none',
            disabled && 'opacity-60',
          )}
          onChange={(event) => onChange(event.target.value)}
        />
      ) : editor ? (
        <EditorContent editor={editor} className={cn(disabled && 'opacity-60')} />
      ) : null}
    </div>
  );
}
