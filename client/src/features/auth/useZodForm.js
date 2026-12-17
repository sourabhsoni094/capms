import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';

export const useZodForm = (schema, options = {}) => useForm({ resolver: zodResolver(schema), mode: 'onTouched', ...options });

/** Props to spread onto an input for aria wiring. */
export const fieldProps = (form, name) => ({
  id: name,
  'aria-invalid': form.formState.errors[name] ? 'true' : 'false',
  'aria-describedby': form.formState.errors[name] ? `${name}-error` : undefined,
  ...form.register(name),
});
