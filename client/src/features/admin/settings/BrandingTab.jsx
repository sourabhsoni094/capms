import { useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { BRAND_IMAGES, DEFAULT_PRIMARY_COLOR } from '@capms/shared';
import { ImageIcon, Upload } from 'lucide-react';
import { toast } from 'sonner';
import { usePermission } from '@/components/auth/usePermission';
import { Field } from '@/components/ui/fields';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { useConfirm } from '@/components/ui/confirm-dialog';
import { Input } from '@/components/ui/input';
import { errorMessage, loadPublicSettings } from '@/lib/api';
import { cn } from '@/lib/utils';
import { fieldProps } from '@/features/auth/useZodForm';
import { assetUrl } from '@/stores/settings';
import { settingsApi } from './api';
import { SectionForm } from './SectionForm';

const HINTS = {
  logoLight: 'Sidebar and sign-in page.',
  logoDark: 'Used in dark mode and on the sign-in page. Optional.',
  favicon: 'Square, at least 32 × 32.',
  loginImage: 'Fills the left half of the sign-in page. Best in portrait, about 1000 × 1200.',
};
const sizeLabel = (mb) => (mb < 1 ? `${mb * 1024} KB` : `${mb} MB`);

function ImageSlot({ slot, path, readOnly, confirm }) {
  const { label, types, maxMb } = BRAND_IMAGES[slot];
  const qc = useQueryClient();
  const input = useRef(null);
  const [busy, setBusy] = useState(false);

  async function run(action) {
    setBusy(true);
    try {
      const res = await action();
      qc.setQueryData(['admin-settings'], res);
      await loadPublicSettings();
      toast.success(res.message);
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  function onPick(e) {
    const file = e.target.files[0];
    e.target.value = ''; // so picking the same file again still fires
    if (!file) return;
    if (file.size > maxMb * 1024 * 1024) toast.error(`The file is too big. The limit is ${sizeLabel(maxMb)}`);
    else run(() => settingsApi.uploadImage(slot, file));
  }

  return (
    <li className="space-y-2">
      <p className="text-sm font-medium">{label}</p>
      <div className={cn('flex h-28 items-center justify-center rounded-md border p-3', slot === 'logoDark' ? 'bg-slate-900' : 'bg-white')}>
        {path ? <img src={assetUrl(path)} alt={`Current: ${label}`} className="max-h-full max-w-full object-contain" /> : <ImageIcon className="size-6 text-slate-400" aria-label="None uploaded" />}
      </div>
      <p className="text-xs text-muted-foreground">
        {HINTS[slot]} {types.map((t) => t.toUpperCase()).join(', ')}, up to {sizeLabel(maxMb)}.
      </p>
      {!readOnly && (
        <div className="flex gap-2">
          <input ref={input} type="file" hidden aria-label={`Upload ${label}`} accept={types.map((t) => `.${t}`).concat(types.includes('jpg') ? '.jpeg' : []).join(',')} onChange={onPick} />
          <Button type="button" variant="outline" size="sm" loading={busy} onClick={() => input.current.click()}>
            <Upload /> {path ? 'Replace' : 'Upload'}
            <span className="sr-only"> {label}</span>
          </Button>
          {path && (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              disabled={busy}
              onClick={() =>
                confirm({ title: `Remove this image?`, description: `${label}: the default is shown instead.`, confirmLabel: 'Remove', destructive: true, onConfirm: () => run(() => settingsApi.removeImage(slot)) })
              }
            >
              Remove<span className="sr-only"> {label}</span>
            </Button>
          )}
        </div>
      )}
    </li>
  );
}

function ColorField({ form }) {
  const value = form.watch('primaryColor');
  const set = (color) => form.setValue('primaryColor', color, { shouldDirty: true, shouldValidate: true });
  return (
    <Field form={form} name="primaryColor" label="Main colour" hint="Buttons, links and the sign-in page. Dark mode uses a lighter shade of it.">
      <div className="flex gap-2">
        <input type="color" aria-label="Pick a colour" value={/^#[0-9a-f]{6}$/i.test(value) ? value : DEFAULT_PRIMARY_COLOR} onChange={(e) => set(e.target.value)} className="h-10 w-12 shrink-0 cursor-pointer rounded-md border bg-background p-1" />
        <Input {...fieldProps(form, 'primaryColor')} maxLength={7} />
        {value !== DEFAULT_PRIMARY_COLOR && (
          <Button type="button" variant="ghost" onClick={() => set(DEFAULT_PRIMARY_COLOR)}>
            Default
          </Button>
        )}
      </div>
    </Field>
  );
}

export function BrandingTab({ data }) {
  const { can } = usePermission();
  const confirm = useConfirm();
  return (
    <div className="space-y-6">
      <SectionForm section="branding" title="Colour and footer" description="Applies to every firm's workspace, the sign-in page and emails." data={data}>
        {(form) => (
          <>
            <ColorField form={form} />
            <Field form={form} name="footerText" label="Footer text" hint="Shown at the bottom of pages and emails. Optional." maxLength={150} />
          </>
        )}
      </SectionForm>
      <Card className="max-w-3xl">
        <CardHeader>
          <CardTitle className="text-base">Images</CardTitle>
          <CardDescription>Saved as soon as you upload them.</CardDescription>
        </CardHeader>
        <CardContent>
          <ul className="grid gap-6 sm:grid-cols-2">
            {Object.keys(BRAND_IMAGES).map((slot) => (
              <ImageSlot key={slot} slot={slot} path={data.values[slot]} readOnly={!can('system_settings.edit')} confirm={confirm} />
            ))}
          </ul>
        </CardContent>
      </Card>
      {confirm.dialog}
    </div>
  );
}
