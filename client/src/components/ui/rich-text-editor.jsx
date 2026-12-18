import { EditorContent, useEditor, useEditorState } from '@tiptap/react';
import StarterKit from '@tiptap/starter-kit';
import TextAlign from '@tiptap/extension-text-align';
import { AlignCenter, AlignLeft, AlignRight, Bold, Heading2, Heading3, Italic, List, ListOrdered, Redo2, Underline, Undo2 } from 'lucide-react';
import { cn } from '@/lib/utils';
import { Select } from './form-controls';

// Only formatting the server keeps when it cleans the HTML (server/src/utils/letterHtml.js).
const extensions = [
  StarterKit.configure({ heading: { levels: [1, 2, 3] }, code: false, codeBlock: false, link: false }),
  TextAlign.configure({ types: ['heading', 'paragraph'] }),
];

const BUTTONS = [
  { label: 'Bold', icon: Bold, run: (c) => c.toggleBold(), active: (e) => e.isActive('bold') },
  { label: 'Italic', icon: Italic, run: (c) => c.toggleItalic(), active: (e) => e.isActive('italic') },
  { label: 'Underline', icon: Underline, run: (c) => c.toggleUnderline(), active: (e) => e.isActive('underline') },
  { label: 'Heading', icon: Heading2, run: (c) => c.toggleHeading({ level: 2 }), active: (e) => e.isActive('heading', { level: 2 }) },
  { label: 'Small heading', icon: Heading3, run: (c) => c.toggleHeading({ level: 3 }), active: (e) => e.isActive('heading', { level: 3 }) },
  { label: 'Bullet list', icon: List, run: (c) => c.toggleBulletList(), active: (e) => e.isActive('bulletList') },
  { label: 'Numbered list', icon: ListOrdered, run: (c) => c.toggleOrderedList(), active: (e) => e.isActive('orderedList') },
  { label: 'Align left', icon: AlignLeft, run: (c) => c.unsetTextAlign(), active: (e) => !e.isActive({ textAlign: 'center' }) && !e.isActive({ textAlign: 'right' }) },
  { label: 'Align centre', icon: AlignCenter, run: (c) => c.setTextAlign('center'), active: (e) => e.isActive({ textAlign: 'center' }) },
  { label: 'Align right', icon: AlignRight, run: (c) => c.setTextAlign('right'), active: (e) => e.isActive({ textAlign: 'right' }) },
];

const toolClass = 'flex size-8 items-center justify-center rounded hover:bg-accent disabled:opacity-40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring [&_svg]:size-4';

/**
 * HTML editor. `initialHtml` is read once; remount with a `key` to load another document.
 * `inserts` ([{ key, label }]) adds a menu that types {key} at the cursor.
 * `onReady(html)` gives the starting document as the editor writes it, to compare changes against.
 */
export function RichTextEditor({ id, label, initialHtml, onChange, onReady, inserts = [], disabled = false, invalid = false }) {
  const editor = useEditor({
    extensions,
    content: initialHtml,
    editable: !disabled,
    editorProps: { attributes: { id, role: 'textbox', 'aria-multiline': 'true', 'aria-label': label, class: 'letter min-h-[320px] p-4 focus:outline-none' } },
    onCreate: ({ editor: e }) => onReady?.(e.getHTML()),
    onUpdate: ({ editor: e }) => onChange(e.getHTML()),
  });
  const state = useEditorState({
    editor,
    selector: ({ editor: e }) => ({ active: BUTTONS.map((b) => Boolean(e && b.active(e))), undo: Boolean(e?.can().undo()), redo: Boolean(e?.can().redo()) }),
  });
  if (!editor) return null;

  return (
    <div className={cn('rounded-md border bg-background', invalid && 'border-destructive', !disabled && 'focus-within:ring-2 focus-within:ring-ring')}>
      {!disabled && (
        <div className="flex flex-wrap items-center gap-0.5 border-b p-1.5" role="group" aria-label="Formatting">
          {BUTTONS.map((b, i) => (
            <button key={b.label} type="button" title={b.label} aria-label={b.label} aria-pressed={state.active[i]} onClick={() => b.run(editor.chain().focus()).run()} className={cn(toolClass, state.active[i] && 'bg-primary/10 text-primary')}>
              <b.icon />
            </button>
          ))}
          <button type="button" title="Undo" aria-label="Undo" disabled={!state.undo} onClick={() => editor.chain().focus().undo().run()} className={toolClass}>
            <Undo2 />
          </button>
          <button type="button" title="Redo" aria-label="Redo" disabled={!state.redo} onClick={() => editor.chain().focus().redo().run()} className={toolClass}>
            <Redo2 />
          </button>
          {inserts.length > 0 && (
            <div className="ml-auto w-52">
              <Select aria-label="Insert a detail" value="" onChange={(e) => editor.chain().focus().insertContent({ type: 'text', text: `{${e.target.value}}` }).run()}>
                <option value="" disabled>
                  Insert a detail...
                </option>
                {inserts.map((p) => (
                  <option key={p.key} value={p.key}>
                    {p.label}
                  </option>
                ))}
              </Select>
            </div>
          )}
        </div>
      )}
      <EditorContent editor={editor} />
    </div>
  );
}
