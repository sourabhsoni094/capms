import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { errorMessage } from '@/lib/api';
import { useZodForm } from '@/features/auth/useZodForm';

/** Show the server's field errors next to the fields, and the message as a toast. */
export function showFormError(form, err) {
  const details = err?.response?.data?.details;
  if (Array.isArray(details)) details.forEach((d) => d.path && form.setError(d.path, { message: d.message }));
  toast.error(errorMessage(err));
}

/**
 * Card with a form that saves as a whole. `save(values)` returns the API response; `valuesFrom(data)`
 * picks the saved values out of it so the form starts clean again. `children(form)` renders fields.
 */
export function FormCard({ title, description, schema, values, save, valuesFrom, readOnly, children, className = 'max-w-3xl' }) {
  const form = useZodForm(schema, { defaultValues: values });
  const onSubmit = form.handleSubmit(async (body) => {
    try {
      const res = await save(body);
      form.reset(valuesFrom(res.data));
      toast.success(res.message);
    } catch (err) {
      showFormError(form, err);
    }
  });
  return (
    <Card className={className}>
      <CardHeader>
        <CardTitle className="text-base">{title}</CardTitle>
        {description && <CardDescription>{description}</CardDescription>}
      </CardHeader>
      <CardContent>
        <form onSubmit={onSubmit} noValidate>
          <fieldset disabled={readOnly} className="grid gap-4 disabled:opacity-70 sm:grid-cols-2">
            {children(form)}
          </fieldset>
          {!readOnly && (
            <div className="mt-6 border-t pt-4">
              <Button type="submit" loading={form.formState.isSubmitting} disabled={!form.formState.isDirty}>
                Save
              </Button>
            </div>
          )}
        </form>
      </CardContent>
    </Card>
  );
}
