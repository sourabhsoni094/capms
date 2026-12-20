import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Dialog } from '@/components/ui/dialog';
import { useZodForm } from '@/features/auth/useZodForm';
import { showFormError } from './FormCard';

/** A form in a dialog. `save(values)` returns the API answer, which goes to `onSaved`. */
export function FormDialog({ title, description, schema, values, save, onSaved, onClose, submitLabel = 'Save', size, children }) {
  const form = useZodForm(schema, { defaultValues: values });
  const onSubmit = form.handleSubmit(async (body) => {
    try {
      const res = await save(body);
      toast.success(res.message);
      onSaved?.(res);
      onClose();
    } catch (err) {
      showFormError(form, err);
    }
  });
  return (
    <Dialog
      open
      size={size}
      onClose={onClose}
      title={title}
      description={description}
      footer={
        <>
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" form="dialog-form" loading={form.formState.isSubmitting}>
            {submitLabel}
          </Button>
        </>
      }
    >
      <form id="dialog-form" onSubmit={onSubmit} noValidate className="grid gap-4 sm:grid-cols-2">
        {children(form)}
      </form>
    </Dialog>
  );
}
