import { useQueryClient } from '@tanstack/react-query';
import { Controller } from 'react-hook-form';
import { SETTINGS_SCHEMAS, SUPER_ADMIN_SETTINGS } from '@capms/shared';
import { toast } from 'sonner';
import { usePermission } from '@/components/auth/usePermission';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Select, Switch } from '@/components/ui/form-controls';
import { FormField } from '@/components/ui/form-field';
import { Input } from '@/components/ui/input';
import { errorMessage, loadPublicSettings } from '@/lib/api';
import { formatDateTime } from '@/lib/utils';
import { fieldProps, useZodForm } from '@/features/auth/useZodForm';
import { useAuthStore } from '@/stores/auth';
import { settingsApi } from './api';

const BLANK_SECRETS = { email: { pass: '' }, payments: { keySecret: '', webhookSecret: '' }, storage: { secretAccessKey: '' } };

/** Card + form + save for one section. `children(form, saved)` renders the fields. */
export function SectionForm({ section, title, description, data, children, beforeSave, footer }) {
  const qc = useQueryClient();
  const { can } = usePermission();
  const isSuperAdmin = useAuthStore((s) => !s.user?.roleId);
  const superOnly = SUPER_ADMIN_SETTINGS.includes(section) && !isSuperAdmin;
  const readOnly = superOnly || !can('system_settings.edit');
  const { values, updatedAt, updatedBy } = data;
  const form = useZodForm(SETTINGS_SCHEMAS[section], { defaultValues: { ...values, ...BLANK_SECRETS[section] } });

  const onSubmit = form.handleSubmit(async (body) => {
    if (beforeSave && !(await beforeSave(body))) return;
    try {
      const res = await settingsApi.update(section, body);
      form.reset({ ...res.data.sections[section].values, ...BLANK_SECRETS[section] });
      qc.setQueryData(['admin-settings'], res);
      await loadPublicSettings();
      toast.success(res.message);
    } catch (err) {
      const details = err?.response?.data?.details;
      if (Array.isArray(details)) details.forEach((d) => d.path && form.setError(d.path, { message: d.message }));
      toast.error(errorMessage(err));
    }
  });

  return (
    <Card className="max-w-3xl">
      <CardHeader>
        <CardTitle className="text-base">{title}</CardTitle>
        <CardDescription>{description}</CardDescription>
      </CardHeader>
      <CardContent>
        {superOnly && <Alert className="mb-4">Only the super admin can change these settings.</Alert>}
        <form onSubmit={onSubmit} noValidate>
          <fieldset disabled={readOnly} className="grid gap-4 disabled:opacity-70 sm:grid-cols-2">
            {children(form, values)}
          </fieldset>
          <div className="mt-6 flex flex-wrap items-center gap-3 border-t pt-4">
            {!readOnly && (
              <Button type="submit" loading={form.formState.isSubmitting} disabled={!form.formState.isDirty}>
                Save
              </Button>
            )}
            <p className="text-xs text-muted-foreground">
              {updatedAt ? `Last saved ${formatDateTime(updatedAt)}${updatedBy ? ` by ${updatedBy}` : ''}` : 'Using the server defaults'}
            </p>
          </div>
        </form>
        {!readOnly && footer?.(form)}
      </CardContent>
    </Card>
  );
}

export function Field({ form, name, label, hint, wide, children, ...input }) {
  return (
    <div className={wide ? 'sm:col-span-2' : undefined}>
      <FormField id={name} label={label} hint={hint} error={form.formState.errors[name]?.message}>
        {children || <Input {...fieldProps(form, name)} {...input} />}
      </FormField>
    </div>
  );
}

export function SelectField({ form, name, label, hint, options }) {
  return (
    <Field form={form} name={name} label={label} hint={hint}>
      <Select {...fieldProps(form, name)}>
        {options.map(([value, text]) => (
          <option key={value} value={value}>
            {text}
          </option>
        ))}
      </Select>
    </Field>
  );
}

export function SwitchField({ form, name, label }) {
  return (
    <div className="sm:col-span-2">
      <Controller control={form.control} name={name} render={({ field }) => <Switch id={name} checked={Boolean(field.value)} onChange={field.onChange} label={label} />} />
    </div>
  );
}

/** The saved value never reaches the browser: blank keeps it, Remove clears it on save. */
export function SecretField({ form, name, label, isSet, hint }) {
  const removing = form.watch(name) === null;
  const set = (value) => form.setValue(name, value, { shouldDirty: true });
  return (
    <FormField
      id={name}
      label={label}
      error={form.formState.errors[name]?.message}
      hint={removing ? 'Will be removed when you save.' : hint}
      labelExtra={
        isSet && (
          <button type="button" onClick={() => set(removing ? '' : null)} className="text-xs font-medium text-primary hover:underline">
            {removing ? 'Keep' : 'Remove'}
            <span className="sr-only"> {label}</span>
          </button>
        )
      }
    >
      {removing ? (
        <Input key="removed" id={name} disabled value="" readOnly />
      ) : (
        <Input key="edit" {...fieldProps(form, name)} type="password" autoComplete="new-password" placeholder={isSet ? 'Saved. Type to replace.' : 'Not set'} />
      )}
    </FormField>
  );
}
