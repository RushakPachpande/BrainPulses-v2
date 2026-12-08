import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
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
import { ImageSourceDialog } from '@/components/image-source-dialog';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Field, FieldLabel } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { VariableInsertMenu } from '@/components/variable-insert-menu';
import { cn } from '@/lib/utils';
import { showStoredEmailImages } from '@/components/email-body-images';
import { variableGroupsForFields, type ActivityKind } from '@/lib/email-variables';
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
  activityKinds,
  onChange,
}: {
  id?: string;
  value: string;
  disabled?: boolean;
  fields?: FormField[];
  activityKinds?: ActivityKind[];
  onChange: (html: string) => void;
}) {
  const sourceRef = useRef<HTMLTextAreaElement>(null);
  const onChangeRef = useRef(onChange);
  const syncing = useRef(0);
  onChangeRef.current = onChange;
  const linkSelection = useRef<{ from: number; to: number; text: string } | null>(null);
  const [linkOpen, setLinkOpen] = useState(false);
  const [linkHref, setLinkHref] = useState('https://');
  const [linkText, setLinkText] = useState('');
  const [imageOpen, setImageOpen] = useState(false);
  const [forceSource, setForceSource] = useState(() => looksLikeDesignedHtml(value));
  const designed = forceSource || looksLikeDesignedHtml(value);
  const groups = useMemo(
    () => variableGroupsForFields(fields, activityKinds),
    [activityKinds, fields],
  );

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
    onUpdate: ({ editor: current }) => {
      if (syncing.current > 0) return;
      onChangeRef.current(current.getHTML());
    },
  });

  const applyExternal = useCallback((apply: () => void) => {
    syncing.current += 1;
    apply();
    queueMicrotask(() => {
      syncing.current = Math.max(0, syncing.current - 1);
    });
  }, []);

  useEffect(() => {
    if (!editor) return;
    applyExternal(() => editor.setEditable(!disabled && !designed));
  }, [applyExternal, disabled, designed, editor]);

  useEffect(() => {
    if (!editor || designed) return;
    if (editor.getHTML() === (value || '<p></p>') || editor.getHTML() === value) return;
    applyExternal(() => {
      editor.commands.setContent(value || '', { emitUpdate: false });
      showStoredEmailImages(editor.view.dom);
    });
  }, [applyExternal, designed, editor, value]);

  useEffect(() => {
    if (looksLikeDesignedHtml(value)) setForceSource(true);
  }, [value]);

  function openLinkDialog() {
    if (!editor) return;
    const { from, to } = editor.state.selection;
    const text = editor.state.doc.textBetween(from, to, ' ');
    linkSelection.current = { from, to, text };
    setLinkHref((editor.getAttributes('link').href as string | undefined) || 'https://');
    setLinkText(text);
    setLinkOpen(true);
  }

  function applyLink() {
    if (!editor) return;
    const href = linkHref.trim();
    if (!href) return;
    const saved = linkSelection.current;
    const label = linkText.trim();
    if (saved && saved.from !== saved.to && (!label || label === saved.text)) {
      editor
        .chain()
        .focus()
        .setTextSelection({ from: saved.from, to: saved.to })
        .extendMarkRange('link')
        .setLink({ href })
        .run();
    } else {
      const from = saved?.from ?? editor.state.selection.from;
      const to = saved?.to ?? editor.state.selection.to;
      editor
        .chain()
        .focus()
        .setTextSelection({ from, to })
        .insertContent({
          type: 'text',
          text: label || href,
          marks: [{ type: 'link', attrs: { href } }],
        })
        .run();
    }
    setLinkOpen(false);
  }

  function insertImage(fileId: string, name: string) {
    if (!editor) return;
    editor
      .chain()
      .focus()
      .insertContent({
        type: 'image',
        attrs: { 'data-file-id': fileId, alt: name, src: '' },
      })
      .run();
    showStoredEmailImages(editor.view.dom);
  }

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
              onClick={openLinkDialog}
            >
              <LinkIcon />
            </Button>
            <Button
              type="button"
              size="icon"
              variant="ghost"
              aria-label="Insert image"
              disabled={disabled || !editor}
              onClick={() => setImageOpen(true)}
            >
              <ImageIcon />
            </Button>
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
      <Dialog open={linkOpen} onOpenChange={setLinkOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Insert link</DialogTitle>
            <DialogDescription>
              Add the address. If nothing is selected, the link text is inserted as well.
            </DialogDescription>
          </DialogHeader>
          <Field>
            <FieldLabel htmlFor="email-link-address">Address</FieldLabel>
            <Input
              id="email-link-address"
              type="url"
              value={linkHref}
              onChange={(event) => setLinkHref(event.target.value)}
            />
          </Field>
          <Field>
            <FieldLabel htmlFor="email-link-text">Link text</FieldLabel>
            <Input
              id="email-link-text"
              value={linkText}
              onChange={(event) => setLinkText(event.target.value)}
            />
          </Field>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setLinkOpen(false)}>
              Cancel
            </Button>
            <Button type="button" disabled={!linkHref.trim()} onClick={applyLink}>
              Insert link
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <ImageSourceDialog
        open={imageOpen}
        onOpenChange={setImageOpen}
        accept="image/png,image/jpeg,image/webp,image/gif"
        upload={uploadEmailImage}
        onPicked={insertImage}
      />
    </div>
  );
}
