import { useState } from 'react';
import { keepPreviousData, useQuery, useQueryClient } from '@tanstack/react-query';
import { leaveBalanceSchema } from '@capms/shared';
import { ChevronLeft, ChevronRight, Pencil, Users } from 'lucide-react';
import { toast } from 'sonner';
import { usePermission } from '@/components/auth/usePermission';
import { showFormError } from '@/components/forms/FormCard';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Dialog } from '@/components/ui/dialog';
import { EmptyState } from '@/components/ui/empty-state';
import { ExportButton } from '@/components/ui/export-button';
import { Field } from '@/components/ui/fields';
import { Select } from '@/components/ui/form-controls';
import { FormField } from '@/components/ui/form-field';
import { SearchInput } from '@/components/ui/list-controls';
import { Skeleton } from '@/components/ui/skeleton';
import { useZodForm } from '@/features/auth/useZodForm';
import { useAuthStore } from '@/stores/auth';
import { leaveApi } from './api';

function BalanceForm({ person, balance, year, onClose }) {
  const qc = useQueryClient();
  const form = useZodForm(leaveBalanceSchema, { defaultValues: { leaveTypeId: balance.type.id, year, adjustment: balance.adjustment, encashed: balance.encashed, note: '' } });
  const onSubmit = form.handleSubmit(async (values) => {
    try {
      toast.success((await leaveApi.updateBalance(person.id, values)).message);
      qc.invalidateQueries({ queryKey: ['leave'] });
      onClose();
    } catch (err) {
      showFormError(form, err);
    }
  });
  return (
    <form id="balance-form" onSubmit={onSubmit} className="grid gap-4 sm:grid-cols-2" noValidate>
      <p className="text-sm text-muted-foreground sm:col-span-2">
        {balance.quota} for the year, {balance.opening} from last year, {balance.used} taken, {balance.pending} waiting.
      </p>
      <Field form={form} name="adjustment" label="Days to add" type="number" step="0.5" hint="Use a minus sign to take days away." />
      {balance.type.encashable && <Field form={form} name="encashed" label="Days cashed in" type="number" step="0.5" min={0} hint="Add the money in payroll." />}
      <Field form={form} name="note" label="Note (optional)" wide maxLength={300} />
    </form>
  );
}

function EditDialog({ row, year, onClose }) {
  const types = row.balances.filter((b) => b.type.paid);
  const [typeId, setTypeId] = useState(types[0]?.type.id);
  const balance = types.find((b) => b.type.id === typeId);
  return (
    <Dialog
      open
      onClose={onClose}
      title={`${row.user.name}'s leave`}
      footer={
        <>
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" form="balance-form">
            Save
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <FormField id="balance-type" label="Leave type">
          <Select id="balance-type" value={typeId} onChange={(e) => setTypeId(e.target.value)}>
            {types.map((b) => (
              <option key={b.type.id} value={b.type.id}>
                {b.type.name}
              </option>
            ))}
          </Select>
        </FormField>
        {balance && <BalanceForm key={typeId} person={row.user} balance={balance} year={year} onClose={onClose} />}
      </div>
    </Dialog>
  );
}

export function Balances() {
  const { can } = usePermission();
  const me = useAuthStore((s) => s.user);
  const [year, setYear] = useState(null);
  const [search, setSearch] = useState('');
  const [editing, setEditing] = useState(null);
  const params = { ...(year && { year }), ...(search && { search }) };
  const { data, isLoading, isError, refetch } = useQuery({ queryKey: ['leave', 'balances', params], queryFn: () => leaveApi.balances(params), placeholderData: keepPreviousData });

  if (isLoading) return <Skeleton className="h-64" />;
  if (isError) return <EmptyState title="Could not load balances" action={<Button variant="outline" onClick={() => refetch()}>Try again</Button>} />;
  const { rows, label, current, year: shown } = data.data;
  const types = rows[0]?.balances.map((b) => b.type) || [];
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        <div className="flex items-center gap-1">
          <Button variant="outline" size="icon" onClick={() => setYear(shown - 1)} aria-label="Previous leave year">
            <ChevronLeft />
          </Button>
          <span className="min-w-24 text-center text-sm font-medium">{label}</span>
          <Button variant="outline" size="icon" onClick={() => setYear(shown + 1)} disabled={shown >= current} aria-label="Next leave year">
            <ChevronRight />
          </Button>
        </div>
        <div className="w-full sm:w-64">
          <SearchInput value={search} onChange={setSearch} label="Search employees" placeholder="Search name" />
        </div>
        <ExportButton path="/leave/balances/export" params={params} name="leave-balances.csv" />
      </div>
      {rows.length === 0 ? (
        <EmptyState icon={Users} title={search ? 'No matches' : 'No employees yet'} />
      ) : (
        <Card className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="border-b bg-muted/40 text-left text-xs text-muted-foreground">
              <tr>
                <th className="px-4 py-3 font-medium">Employee</th>
                {types.map((t) => (
                  <th key={t.id} className="px-4 py-3 text-right font-medium">
                    {t.name}
                  </th>
                ))}
                <th className="px-4 py-3">
                  <span className="sr-only">Actions</span>
                </th>
              </tr>
            </thead>
            <tbody className="divide-y">
              {rows.map((row) => (
                <tr key={row.user.id}>
                  <td className="whitespace-nowrap px-4 py-3 font-medium">{row.user.name}</td>
                  {row.balances.map((b) => (
                    <td key={b.type.id} className="whitespace-nowrap px-4 py-3 text-right tabular-nums">
                      {b.type.paid ? b.available : b.used}
                      <span className="block text-xs text-muted-foreground">{b.type.paid ? `${b.used} taken` : 'taken'}</span>
                    </td>
                  ))}
                  <td className="px-4 py-2 text-right">
                    {can('leave.edit') && (row.user.id !== me.id || me.role === 'company') && (
                      <Button variant="ghost" size="icon" onClick={() => setEditing(row)} aria-label={`Change ${row.user.name}'s balance`}>
                        <Pencil />
                      </Button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
      )}
      {editing && <EditDialog row={editing} year={shown} onClose={() => setEditing(null)} />}
    </div>
  );
}
