import { TASK_PRIORITIES, TASK_REPEATS, taskSchema } from '@capms/shared';
import { Plus, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { Controller, useFieldArray } from 'react-hook-form';
import { toast } from 'sonner';
import { usePermission } from '@/components/auth/usePermission';
import { showFormError } from '@/components/forms/FormCard';
import { ClientPicker } from '@/components/pickers/ClientPicker';
import { PeoplePicker } from '@/components/pickers/PeoplePicker';
import { Button } from '@/components/ui/button';
import { Dialog } from '@/components/ui/dialog';
import { Field, SelectField, SwitchField } from '@/components/ui/fields';
import { Textarea } from '@/components/ui/form-controls';
import { FormField } from '@/components/ui/form-field';
import { Input } from '@/components/ui/input';
import { fieldProps, useZodForm } from '@/features/auth/useZodForm';
import { useAuthStore } from '@/stores/auth';
import { tasksApi, useRefreshTasks } from './api';

const valuesOf = (t) => ({
  title: t.title, description: t.description, clientId: t.client?.id || '', assigneeIds: t.assignees.map((a) => a.id), priority: t.priority, status: t.status,
  startDate: t.startDate, dueDate: t.dueDate, checklist: t.steps, repeat: t.repeat, repeatUntil: t.repeatUntil, applyToSeries: false,
});

/** Add a task, or edit `task`. `defaults` fills in a new one, such as the day clicked in the calendar. */
export function TaskFormDialog({ task, defaults, options, onClose, onSaved }) {
  const refresh = useRefreshTasks();
  const { hasModule } = usePermission();
  const me = useAuthStore((s) => s.user);
  const [client, setClient] = useState(task?.client || null);
  const form = useZodForm(taskSchema, {
    defaultValues: task
      ? valuesOf(task)
      : {
          title: '', description: '', clientId: '', assigneeIds: options.team ? [] : [me.id], priority: 'normal', status: options.statuses.find((s) => !s.done).id,
          startDate: '', dueDate: '', checklist: [], repeat: '', repeatUntil: '', applyToSeries: false, ...defaults,
        },
  });
  const steps = useFieldArray({ control: form.control, name: 'checklist', keyName: 'key' });
  const repeat = form.watch('repeat');

  const onSubmit = form.handleSubmit(async (values) => {
    try {
      const res = task ? await tasksApi.update(task.id, values) : await tasksApi.create(values);
      toast.success(res.message);
      refresh();
      onSaved?.(res);
      onClose();
    } catch (err) {
      showFormError(form, err);
    }
  });

  return (
    <Dialog
      open
      onClose={onClose}
      size="lg"
      title={task ? 'Edit task' : 'New task'}
      footer={
        <>
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" form="task-form" loading={form.formState.isSubmitting}>
            {task ? 'Save' : 'Add task'}
          </Button>
        </>
      }
    >
      <form id="task-form" onSubmit={onSubmit} className="grid gap-4 sm:grid-cols-2" noValidate>
        <Field form={form} name="title" label="Title" wide autoFocus maxLength={200} />
        {hasModule('clients') && (
          <FormField id="clientId" label="Client" error={form.formState.errors.clientId?.message}>
            <ClientPicker
              id="clientId"
              value={client}
              invalid={form.formState.errors.clientId}
              onChange={(c) => {
                setClient(c);
                form.setValue('clientId', c?.id || '', { shouldDirty: true, shouldValidate: true });
              }}
            />
          </FormField>
        )}
        <FormField id="assigneeIds" label="Assigned to" error={form.formState.errors.assigneeIds?.message}>
          <Controller control={form.control} name="assigneeIds" render={({ field }) => <PeoplePicker id="assigneeIds" people={options.people} value={field.value} onChange={field.onChange} />} />
        </FormField>
        <SelectField form={form} name="status" label="Status" options={options.statuses.map((s) => [s.id, s.name])} />
        <SelectField form={form} name="priority" label="Priority" options={Object.entries(TASK_PRIORITIES)} />
        <Field form={form} name="startDate" label="Start date" type="date" />
        <Field form={form} name="dueDate" label="Due date" type="date" />
        <Field form={form} name="description" label="Description" wide>
          <Textarea {...fieldProps(form, 'description')} rows={3} maxLength={5000} />
        </Field>
        <div className="space-y-2 sm:col-span-2">
          <p className="text-sm font-medium">Checklist</p>
          {steps.fields.map((row, i) => (
            <div key={row.key} className="flex gap-2">
              <Input {...form.register(`checklist.${i}.text`)} aria-label={`Step ${i + 1}`} maxLength={200} aria-invalid={Boolean(form.formState.errors.checklist?.[i])} />
              <Button type="button" variant="ghost" size="icon" onClick={() => steps.remove(i)} aria-label={`Remove step ${i + 1}`}>
                <Trash2 className="text-destructive" />
              </Button>
            </div>
          ))}
          <Button type="button" variant="outline" size="sm" onClick={() => steps.append({ text: '', done: false })}>
            <Plus /> Add step
          </Button>
        </div>
        <SelectField form={form} name="repeat" label="Repeats" options={[['', 'Does not repeat'], ...Object.entries(TASK_REPEATS)]} />
        {repeat && <Field form={form} name="repeatUntil" label="Until (optional)" type="date" />}
        {repeat && task?.repeat === repeat && <SwitchField form={form} name="applyToSeries" label="Use these details for the next ones too" />}
      </form>
    </Dialog>
  );
}
