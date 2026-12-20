import { FIRM_SETTINGS_SCHEMAS, TASK_COLOURS } from '@capms/shared';
import { ArrowDown, ArrowUp, Plus, Trash2 } from 'lucide-react';
import { useFieldArray } from 'react-hook-form';
import { FormCard } from '@/components/forms/FormCard';
import { Button } from '@/components/ui/button';
import { Select } from '@/components/ui/form-controls';
import { Input } from '@/components/ui/input';
import { COLOUR_NAMES } from '@/features/tasks/parts';

function Columns({ form }) {
  const { fields, append, remove, move } = useFieldArray({ control: form.control, name: 'statuses', keyName: 'key' });
  const { statuses: error } = form.formState.errors;
  return (
    <div className="space-y-2 sm:col-span-2">
      {fields.map((row, i) => (
        <div key={row.key} className="grid items-center gap-2 rounded-md border p-2 sm:grid-cols-[1fr_8rem_11rem_auto]">
          <Input {...form.register(`statuses.${i}.name`)} aria-label={`Name of column ${i + 1}`} aria-invalid={Boolean(error?.[i]?.name)} maxLength={30} />
          <Select {...form.register(`statuses.${i}.colour`)} aria-label={`Colour of column ${i + 1}`}>
            {TASK_COLOURS.map((c) => (
              <option key={c} value={c}>
                {COLOUR_NAMES[c]}
              </option>
            ))}
          </Select>
          <Select {...form.register(`statuses.${i}.done`, { setValueAs: (v) => v === true || v === 'true' })} aria-label={`Meaning of column ${i + 1}`}>
            <option value="false">Still open</option>
            <option value="true">Task is finished</option>
          </Select>
          <span className="flex">
            <Button type="button" variant="ghost" size="icon" disabled={i === 0} onClick={() => move(i, i - 1)} aria-label={`Move column ${i + 1} up`}>
              <ArrowUp />
            </Button>
            <Button type="button" variant="ghost" size="icon" disabled={i === fields.length - 1} onClick={() => move(i, i + 1)} aria-label={`Move column ${i + 1} down`}>
              <ArrowDown />
            </Button>
            <Button type="button" variant="ghost" size="icon" onClick={() => remove(i)} aria-label={`Remove column ${i + 1}`}>
              <Trash2 className="text-destructive" />
            </Button>
          </span>
        </div>
      ))}
      {(error?.message || error?.root?.message) && <p className="text-sm text-destructive">{error.message || error.root.message}</p>}
      <Button type="button" variant="outline" size="sm" disabled={fields.length >= 8} onClick={() => append({ id: `c${Date.now().toString(36)}`, name: '', colour: 'slate', done: false })}>
        <Plus /> Add column
      </Button>
    </div>
  );
}

export const TaskColumns = ({ settings, save, readOnly }) => (
  <FormCard
    title="Workboard columns"
    description="The steps a task goes through. Move the tasks out of a column before you remove it."
    schema={FIRM_SETTINGS_SCHEMAS.tasks}
    values={settings.tasks}
    save={save}
    valuesFrom={(s) => s.tasks}
    readOnly={readOnly}
  >
    {(form) => <Columns form={form} />}
  </FormCard>
);
