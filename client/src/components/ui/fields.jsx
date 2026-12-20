import { Controller, get } from 'react-hook-form';
import { Select, Switch } from '@/components/ui/form-controls';
import { FormField } from '@/components/ui/form-field';
import { Input } from '@/components/ui/input';
import { fieldProps } from '@/features/auth/useZodForm';

/* Form fields for a react-hook-form `form`, inside a two-column grid. */

export function Field({ form, name, label, hint, wide, children, ...input }) {
  return (
    <div className={wide ? 'sm:col-span-2' : undefined}>
      <FormField id={name} label={label} hint={hint} error={get(form.formState.errors, name)?.message}>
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
