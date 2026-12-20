import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { addDays, GST_RATES, INDIAN_STATES, invoiceSchema, invoiceTotals, stateTaxName } from '@capms/shared';
import { Plus, Trash2 } from 'lucide-react';
import { useFieldArray } from 'react-hook-form';
import { toast } from 'sonner';
import { showFormError } from '@/components/forms/FormCard';
import { ClientPicker } from '@/components/pickers/ClientPicker';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Field, SelectField } from '@/components/ui/fields';
import { Textarea } from '@/components/ui/form-controls';
import { fieldProps, useZodForm } from '@/features/auth/useZodForm';
import { formatDay, formatMoney } from '@/lib/utils';
import { invoicesApi } from './api';
import { money, Sums } from './parts';

const LINE = { description: '', sac: '', quantity: 1, rate: '', gstRate: 18, service: '', period: '', timeEntryIds: [] };
const pick = (from, keys) => Object.fromEntries(Object.keys(keys).map((k) => [k, from[k] ?? keys[k]]));

const blankInvoice = (d) => ({ clientId: '', date: d.today, dueDate: addDays(d.today, d.dueDays), placeOfSupply: d.firmState, lines: [{ ...LINE, sac: d.sacCode }], notes: '', terms: d.terms });
const draftValues = (inv) => ({ ...pick(inv, { date: '', dueDate: '', placeOfSupply: '', notes: '', terms: '' }), clientId: inv.client.id || '', lines: inv.lines.map((l) => pick(l, LINE)) });

/** Fees and hours of the client that are not on the invoice yet. */
function ReadyToBill({ suggestions, lines, onAdd, defaults }) {
  const taken = new Set(lines.flatMap((l) => l.timeEntryIds || []));
  const services = suggestions.services.filter((s) => !lines.some((l) => l.service === s.name && l.period === s.period));
  const hours = suggestions.hours.filter((g) => !g.timeEntryIds.some((id) => taken.has(id)));
  if (!services.length && !hours.length) return null;
  const base = { ...LINE, sac: defaults.sacCode };
  const row = (key, title, detail, badge, line) => (
    <li key={key} className="flex items-center justify-between gap-3 py-2">
      <div className="min-w-0 text-sm">
        <p className="font-medium">
          {title} {badge}
        </p>
        <p className="text-xs text-muted-foreground">{detail}</p>
      </div>
      <Button type="button" size="sm" variant="outline" onClick={() => onAdd([{ ...base, ...line }])} aria-label={`Add ${title}`}>
        <Plus /> Add
      </Button>
    </li>
  );
  const hoursLine = (g) => ({ description: `${g.task || 'Professional services'}, ${g.person}, ${formatDay(g.from)} to ${formatDay(g.to)}`, quantity: g.hours, rate: defaults.hourlyRate || '', timeEntryIds: g.timeEntryIds });
  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">Ready to bill</CardTitle>
      </CardHeader>
      <CardContent>
        <ul className="divide-y">
          {services.map((s) =>
            row(`${s.name}-${s.period}`, s.label, `Regular fee, ${formatMoney(s.fee)}`, s.billed && <Badge variant="secondary">Billed already</Badge>, { description: s.label, rate: s.fee, service: s.name, period: s.period }),
          )}
          {hours.map((g) => row(g.key, `${g.person}${g.task ? `, ${g.task}` : ''}`, `${g.hours} approved hours, ${formatDay(g.from)} to ${formatDay(g.to)}`, null, hoursLine(g)))}
        </ul>
        {hours.length > 1 && (
          <Button type="button" size="sm" variant="outline" className="mt-3" onClick={() => onAdd(hours.map((g) => ({ ...base, ...hoursLine(g) })))}>
            Add all hours
          </Button>
        )}
      </CardContent>
    </Card>
  );
}

/** `save(values)` stores the draft. `children(submit, busy)` renders the buttons. */
export function InvoiceForm({ invoice, defaults, save, readOnly, children }) {
  const form = useZodForm(invoiceSchema, { defaultValues: invoice ? draftValues(invoice) : blankInvoice(defaults) });
  const [client, setClient] = useState(invoice?.client.id ? { id: invoice.client.id, name: invoice.client.name } : null);
  const list = useFieldArray({ control: form.control, name: 'lines' });
  const values = form.watch();
  const { errors } = form.formState;

  const suggestions = useQuery({
    queryKey: ['invoices', 'suggest', client?.id, values.date, invoice?.id],
    queryFn: () => invoicesApi.suggest({ clientId: client.id, date: values.date, invoiceId: invoice?.id }),
    enabled: Boolean(client && values.date && !readOnly),
  });
  const suggested = suggestions.data?.data;

  const onClient = async (c) => {
    setClient(c);
    form.setValue('clientId', c?.id || '', { shouldValidate: Boolean(c), shouldDirty: true });
    // Fees and hours belong to the client they came from.
    const own = form.getValues('lines').filter((l) => !l.service && !l.timeEntryIds?.length);
    list.replace(own.length ? own : [{ ...LINE, sac: defaults.sacCode }]);
    if (c) {
      const { data } = await invoicesApi.suggest({ clientId: c.id, date: form.getValues('date') }).catch(() => ({}));
      if (data?.placeOfSupply) form.setValue('placeOfSupply', data.placeOfSupply, { shouldDirty: true });
    }
  };
  const onAdd = (lines) => {
    const filled = form.getValues('lines').filter((l) => l.description || l.rate);
    list.replace([...filled, ...lines]);
  };
  const submit = (then) =>
    form.handleSubmit(async (body) => {
      try {
        const res = await save(body);
        form.reset(draftValues(res.data));
        if (then) await then(res.data);
        else toast.success(res.message);
      } catch (err) {
        showFormError(form, err);
      }
    })();

  const sameState = values.placeOfSupply === defaults.firmState;
  const totals = invoiceTotals(values.lines, { sameState, taxed: defaults.taxed });
  const half = stateTaxName(values.placeOfSupply);
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        submit();
      }}
      noValidate
      className="space-y-6"
    >
      {!defaults.taxed && <Alert title="No GST is charged">Your firm has no GSTIN in Settings, so these invoices are made without tax.</Alert>}
      <fieldset disabled={readOnly} className="space-y-6">
        <Card>
          <CardContent className="grid gap-4 pt-6 sm:grid-cols-2">
            <Field form={form} name="clientId" label="Client">
              <ClientPicker id="clientId" value={client} onChange={onClient} invalid={errors.clientId} disabled={readOnly} />
            </Field>
            <SelectField form={form} name="placeOfSupply" label="Place of supply" hint={defaults.taxed ? `Charges ${sameState ? `CGST + ${half}` : 'IGST'}.` : undefined} options={[['', 'Choose a state'], ...INDIAN_STATES.map((s) => [s, s])]} />
            <Field form={form} name="date" label="Invoice date" type="date" max={defaults.today} />
            <Field form={form} name="dueDate" label="Due date" type="date" min={values.date} />
          </CardContent>
        </Card>
        {suggested && <ReadyToBill suggestions={suggested} lines={values.lines} onAdd={onAdd} defaults={defaults} />}
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Lines</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            {list.fields.map((f, i) => {
              const name = (k) => `lines.${i}.${k}`;
              return (
                <div key={f.id} className="rounded-md border p-3" role="group" aria-label={`Line ${i + 1}`}>
                  <div className="grid grid-cols-2 gap-3 sm:grid-cols-12">
                    <div className="col-span-2 sm:col-span-12">
                      <Field form={form} name={name('description')} label="Description" />
                    </div>
                    <div className="sm:col-span-2">
                      <Field form={form} name={name('sac')} label="SAC" inputMode="numeric" />
                    </div>
                    <div className="sm:col-span-2">
                      <Field form={form} name={name('quantity')} label={f.timeEntryIds?.length ? 'Hours' : 'Quantity'} type="number" min={0} step="any" />
                    </div>
                    <div className="sm:col-span-3">
                      <Field form={form} name={name('rate')} label="Rate (₹)" type="number" min={0} step="any" />
                    </div>
                    {defaults.taxed && (
                      <div className="sm:col-span-2">
                        <SelectField form={form} name={name('gstRate')} label="GST" options={GST_RATES.map((r) => [r, `${r}%`])} />
                      </div>
                    )}
                    <div className="col-span-2 flex items-end justify-end gap-2 sm:col-span-3 sm:pb-1">
                      <p className="py-2 text-sm font-medium tabular-nums">{money(totals.lines[i]?.amount)}</p>
                      <Button type="button" variant="ghost" size="icon" onClick={() => list.remove(i)} disabled={list.fields.length === 1} aria-label={`Remove line ${i + 1}`}>
                        <Trash2 className="text-destructive" />
                      </Button>
                    </div>
                  </div>
                </div>
              );
            })}
            {!readOnly && (
              <Button type="button" variant="outline" size="sm" onClick={() => list.append({ ...LINE, sac: defaults.sacCode })}>
                <Plus /> Add line
              </Button>
            )}
            <Sums
              rows={[
                ['Taxable value', totals.taxable],
                ...(defaults.taxed ? (sameState ? [['CGST', totals.cgst], [half, totals.sgst]] : [['IGST', totals.igst]]) : []),
                ...(totals.roundOff ? [['Round off', totals.roundOff]] : []),
                ['Total', totals.total, true],
              ]}
            />
          </CardContent>
        </Card>
        <Card>
          <CardContent className="grid gap-4 pt-6 sm:grid-cols-2">
            <Field form={form} name="notes" label="Notes">
              <Textarea {...fieldProps(form, 'notes')} rows={3} maxLength={1000} />
            </Field>
            <Field form={form} name="terms" label="Terms">
              <Textarea {...fieldProps(form, 'terms')} rows={3} maxLength={1000} />
            </Field>
          </CardContent>
        </Card>
      </fieldset>
      {children(submit, form.formState.isSubmitting)}
    </form>
  );
}
