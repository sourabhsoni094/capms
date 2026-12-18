import { useEffect, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { fillPlaceholders, LETTER_PLACEHOLDERS, LETTER_TYPES, letterTemplateSchema, placeholderProblem } from '@capms/shared';
import { Eye } from 'lucide-react';
import { toast } from 'sonner';
import { usePermission } from '@/components/auth/usePermission';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { useConfirm } from '@/components/ui/confirm-dialog';
import { Dialog } from '@/components/ui/dialog';
import { EmptyState } from '@/components/ui/empty-state';
import { FormField } from '@/components/ui/form-field';
import { Input } from '@/components/ui/input';
import { RichTextEditor } from '@/components/ui/rich-text-editor';
import { Skeleton } from '@/components/ui/skeleton';
import { errorMessage } from '@/lib/api';
import { cn, formatDateTime } from '@/lib/utils';
import { settingsApi } from './api';

const SAMPLE = Object.fromEntries(LETTER_PLACEHOLDERS.map((p) => [p.key, p.sample]));
const KEY = ['letter-templates'];

/** Problems as { title, body }, empty when the letter can be saved. */
function problemsIn(letter) {
  const result = letterTemplateSchema.safeParse(letter);
  const errors = result.success ? {} : Object.fromEntries(result.error.issues.map((i) => [i.path[0], i.message]));
  if (!letter.body.replace(/<[^>]*>/g, '').trim()) errors.body = 'The letter is empty';
  return { title: placeholderProblem(letter.title), body: placeholderProblem(letter.body), ...errors };
}

function LetterEditor({ template, readOnly, onDirty, onReset, confirm }) {
  const qc = useQueryClient();
  const [letter, setLetter] = useState({ title: template.title, body: template.body });
  const [original, setOriginal] = useState(letter);
  const [errors, setErrors] = useState({});
  const [saving, setSaving] = useState(false);
  const [preview, setPreview] = useState(false);
  const dirty = letter.title !== original.title || letter.body !== original.body;

  useEffect(() => {
    onDirty(dirty);
    return () => onDirty(false);
  }, [dirty, onDirty]);

  async function save() {
    const found = problemsIn(letter);
    setErrors(found);
    if (found.title || found.body) return;
    setSaving(true);
    try {
      const res = await settingsApi.updateLetter(template.type, letter);
      setOriginal(letter);
      qc.setQueryData(KEY, res);
      toast.success(res.message);
    } catch (err) {
      const details = err?.response?.data?.details;
      if (Array.isArray(details)) setErrors(Object.fromEntries(details.map((d) => [d.path, d.message])));
      toast.error(errorMessage(err));
    } finally {
      setSaving(false);
    }
  }

  const reset = () =>
    confirm({
      title: 'Reset this letter?',
      description: 'Your version is deleted and the built-in text comes back.',
      confirmLabel: 'Reset',
      destructive: true,
      onConfirm: async () => {
        try {
          const res = await settingsApi.resetLetter(template.type);
          qc.setQueryData(KEY, res);
          onReset();
          toast.success(res.message);
        } catch (err) {
          toast.error(errorMessage(err));
        }
      },
    });

  return (
    <div className="space-y-4">
      <FormField id="letter-title" label="Title" error={errors.title}>
        <Input id="letter-title" value={letter.title} maxLength={150} disabled={readOnly} aria-invalid={Boolean(errors.title)} onChange={(e) => setLetter((l) => ({ ...l, title: e.target.value }))} />
      </FormField>
      <FormField id="letter-body" error={errors.body} hint="Details in {braces} are filled in for each employee.">
        <RichTextEditor
          id="letter-body"
          label="Letter text"
          initialHtml={template.body}
          inserts={LETTER_PLACEHOLDERS}
          disabled={readOnly}
          invalid={Boolean(errors.body)}
          onReady={(body) => {
            setLetter((l) => ({ ...l, body }));
            setOriginal((o) => ({ ...o, body }));
          }}
          onChange={(body) => setLetter((l) => ({ ...l, body }))}
        />
      </FormField>
      <div className="flex flex-wrap items-center gap-3 border-t pt-4">
        {!readOnly && (
          <Button onClick={save} loading={saving} disabled={!dirty}>
            Save
          </Button>
        )}
        <Button variant="outline" onClick={() => setPreview(true)}>
          <Eye /> Preview
        </Button>
        {!readOnly && !template.isDefault && (
          <Button variant="ghost" onClick={reset}>
            Reset to default
          </Button>
        )}
        <p className="text-xs text-muted-foreground">
          {template.isDefault ? 'Built-in text' : `Last saved ${formatDateTime(template.updatedAt)}${template.updatedBy ? ` by ${template.updatedBy}` : ''}`}
        </p>
      </div>
      <Dialog open={preview} onClose={() => setPreview(false)} title={fillPlaceholders(letter.title, SAMPLE, String)} description="With sample details" size="lg">
        {/* Safe: the editor only produces its own tags, and filled-in values are escaped. */}
        <div className="letter rounded-md border bg-white p-6 text-slate-900" dangerouslySetInnerHTML={{ __html: fillPlaceholders(letter.body, SAMPLE) }} />
      </Dialog>
    </div>
  );
}

/** `dirtyRef.current` tells the page whether leaving this tab would lose edits. */
export default function LettersTab({ dirtyRef }) {
  const { can } = usePermission();
  const confirm = useConfirm();
  const [type, setType] = useState('offer');
  const [resets, setResets] = useState(0); // remounts the editor so it loads the built-in text
  const { data, isLoading, isError, refetch } = useQuery({ queryKey: KEY, queryFn: settingsApi.letters });
  const onDirty = useRef((dirty) => {
    dirtyRef.current = dirty;
  }).current;

  useEffect(() => {
    const warn = (e) => dirtyRef.current && e.preventDefault();
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirtyRef]);

  if (isLoading) return <Skeleton className="h-[500px]" />;
  if (isError) return <EmptyState title="Could not load letters" action={<Button variant="outline" onClick={() => refetch()}>Try again</Button>} />;
  const template = data.data.find((t) => t.type === type);

  const pick = (next) => {
    if (next === type) return;
    if (!dirtyRef.current) setType(next);
    else confirm({ title: 'Leave without saving?', description: 'Your changes to this letter will be lost.', confirmLabel: 'Leave', destructive: true, onConfirm: () => setType(next) });
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">Letter templates</CardTitle>
        <CardDescription>The starting text for letters firms give their employees.</CardDescription>
      </CardHeader>
      <CardContent className="grid gap-6 lg:grid-cols-[220px_1fr]">
        <ul className="flex flex-wrap gap-1 lg:flex-col" aria-label="Letters">
          {data.data.map((t) => (
            <li key={t.type}>
              <button
                type="button"
                aria-current={t.type === type}
                onClick={() => pick(t.type)}
                className={cn('w-full rounded-md px-3 py-2 text-left text-sm font-medium', t.type === type ? 'bg-primary/10 text-primary' : 'text-muted-foreground hover:bg-accent')}
              >
                {LETTER_TYPES[t.type]}
                {!t.isDefault && <span className="block text-xs font-normal">Edited</span>}
              </button>
            </li>
          ))}
        </ul>
        <LetterEditor key={`${type}-${resets}`} template={template} readOnly={!can('system_settings.edit')} onDirty={onDirty} onReset={() => setResets((n) => n + 1)} confirm={confirm} />
      </CardContent>
      {confirm.dialog}
    </Card>
  );
}
