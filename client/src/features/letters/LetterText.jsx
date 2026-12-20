import { useState } from 'react';
import { letterTemplateSchema } from '@capms/shared';
import { Eye } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Dialog } from '@/components/ui/dialog';
import { FormField } from '@/components/ui/form-field';
import { Input } from '@/components/ui/input';
import { RichTextEditor } from '@/components/ui/rich-text-editor';
import { errorMessage } from '@/lib/api';

/** A letter on white paper. The HTML was cleaned by the server, or comes from the editor, which only makes its own tags. */
export const Paper = ({ html }) => <div className="letter rounded-md border bg-white p-6 text-slate-900 sm:p-10" dangerouslySetInnerHTML={{ __html: html }} />;

/** Edit the words of a letter. `save({ title, body })` does the rest. */
export function LetterText({ initial, save, submitLabel, extra }) {
  const [letter, setLetter] = useState({ title: initial.title, body: initial.body });
  const [errors, setErrors] = useState({});
  const [saving, setSaving] = useState(false);
  const [preview, setPreview] = useState(false);

  async function onSave() {
    const result = letterTemplateSchema.safeParse(letter);
    const found = result.success ? {} : Object.fromEntries(result.error.issues.map((i) => [i.path[0], i.message]));
    setErrors(found);
    if (!result.success) return;
    setSaving(true);
    try {
      await save(result.data);
    } catch (err) {
      const details = err?.response?.data?.details;
      if (Array.isArray(details)) setErrors(Object.fromEntries(details.map((d) => [d.path, d.message])));
      toast.error(errorMessage(err));
      setSaving(false);
    }
  }
  return (
    <div className="space-y-4">
      <FormField id="letter-title" label="Title" error={errors.title}>
        <Input id="letter-title" value={letter.title} maxLength={150} aria-invalid={Boolean(errors.title)} onChange={(e) => setLetter((l) => ({ ...l, title: e.target.value }))} />
      </FormField>
      <FormField id="letter-body" error={errors.body}>
        <RichTextEditor id="letter-body" label="Letter text" initialHtml={initial.body} invalid={Boolean(errors.body)} onChange={(body) => setLetter((l) => ({ ...l, body }))} />
      </FormField>
      <div className="flex flex-wrap gap-2">
        <Button onClick={onSave} loading={saving}>
          {submitLabel}
        </Button>
        <Button variant="outline" onClick={() => setPreview(true)}>
          <Eye /> Preview
        </Button>
        {extra}
      </div>
      <Dialog open={preview} onClose={() => setPreview(false)} title={letter.title} size="lg">
        <Paper html={letter.body} />
      </Dialog>
    </div>
  );
}
