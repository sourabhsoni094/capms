import { useState } from 'react';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { ATTENDANCE_STATUS, attendanceDaySchema, formatMinutes, MANUAL_STATUSES, weekdayOf, WEEKDAYS } from '@capms/shared';
import { FileSpreadsheet, Users } from 'lucide-react';
import { toast } from 'sonner';
import { Can } from '@/components/auth/Can';
import { usePermission } from '@/components/auth/usePermission';
import { showFormError } from '@/components/forms/FormCard';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Dialog } from '@/components/ui/dialog';
import { EmptyState } from '@/components/ui/empty-state';
import { Field, SelectField } from '@/components/ui/fields';
import { Select } from '@/components/ui/form-controls';
import { SearchInput } from '@/components/ui/list-controls';
import { Skeleton } from '@/components/ui/skeleton';
import { useZodForm } from '@/features/auth/useZodForm';
import { employeesApi } from '@/features/users/api';
import { errorMessage } from '@/lib/api';
import { downloadFile } from '@/lib/download';
import { cn, formatDay } from '@/lib/utils';
import { useAuthStore } from '@/stores/auth';
import { attendanceApi, useRefreshAttendance } from './api';
import { CELL_TONE, describeDay, MonthNav, thisMonth } from './status';

function EditDayDialog({ person, cell, onClose }) {
  const { can } = usePermission();
  const refresh = useRefreshAttendance();
  const [clearing, setClearing] = useState(false);
  const recorded = Boolean(cell.source);
  const form = useZodForm(attendanceDaySchema, {
    // A status set by hand is shown, so that saving a note does not quietly undo it.
    defaultValues: { clockIn: cell.clockIn || '', clockOut: cell.clockOut || '', status: cell.source === 'manual' ? cell.status : '', note: cell.note || '' },
  });
  const done = (res) => {
    toast.success(res.message);
    refresh();
    onClose();
  };
  const onSubmit = form.handleSubmit(async (values) => {
    try {
      done(await attendanceApi.editDay(person.id, cell.date, values));
    } catch (err) {
      showFormError(form, err);
    }
  });
  const onClear = async () => {
    setClearing(true);
    try {
      done(await attendanceApi.clearDay(person.id, cell.date));
    } catch (err) {
      toast.error(errorMessage(err));
      setClearing(false);
    }
  };
  return (
    <Dialog
      open
      onClose={onClose}
      title={`${person.name}, ${formatDay(cell.date)}`}
      description={describeDay(cell)}
      footer={
        <>
          {recorded && can('attendance.delete') && (
            <Button variant="ghost" className="mr-auto text-destructive" onClick={onClear} loading={clearing}>
              Clear this day
            </Button>
          )}
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" form="day-form" loading={form.formState.isSubmitting}>
            Save
          </Button>
        </>
      }
    >
      <form id="day-form" onSubmit={onSubmit} className="grid gap-4 sm:grid-cols-2" noValidate>
        <Field form={form} name="clockIn" label="Clock-in" type="time" />
        <Field form={form} name="clockOut" label="Clock-out" type="time" />
        <SelectField form={form} name="status" label="Status" hint="Choose one to override the times." options={[['', 'Work out from the times'], ...MANUAL_STATUSES.map((s) => [s, ATTENDANCE_STATUS[s].label])]} />
        <Field form={form} name="note" label="Note" maxLength={300} />
      </form>
    </Dialog>
  );
}

const COLUMNS = [
  ['present', 'P'],
  ['half_day', 'HD'],
  ['absent', 'A'],
  ['leave', 'L'],
  ['late', 'Late'],
];

export function Register() {
  const { can, hasModule } = usePermission();
  const me = useAuthStore((s) => s.user);
  const [month, setMonth] = useState(thisMonth);
  const [filters, setFilters] = useState({ search: '', departmentId: '', branchId: '' });
  const [editing, setEditing] = useState(null); // { person, cell }
  const [exporting, setExporting] = useState(false);
  const set = (key) => (value) => setFilters((f) => ({ ...f, [key]: value }));

  const params = { month, ...Object.fromEntries(Object.entries(filters).filter(([, v]) => v)) };
  const { data, isLoading, isError, refetch } = useQuery({ queryKey: ['attendance', 'register', params], queryFn: () => attendanceApi.register(params), placeholderData: keepPreviousData });
  const mayFilter = hasModule('users') && can('users.view');
  const { data: options } = useQuery({ queryKey: ['employee-options'], queryFn: employeesApi.options, enabled: mayFilter });

  const onExport = async () => {
    setExporting(true);
    try {
      await downloadFile('/attendance/register/export', params, `attendance-${month}.xlsx`);
    } catch (err) {
      toast.error(errorMessage(err, 'Could not export the register'));
    } finally {
      setExporting(false);
    }
  };

  const filtered = Boolean(filters.search || filters.departmentId || filters.branchId);
  const register = data?.data;
  const editable = (person, cell) => can('attendance.edit') && cell.date <= register.today && (person.id !== me.id || me.role === 'company');

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        <MonthNav month={month} onChange={setMonth} />
        <div className="w-full sm:w-56">
          <SearchInput value={filters.search} onChange={set('search')} label="Search employees" placeholder="Search name" />
        </div>
        {options?.data.departments.length > 0 && (
          <Select aria-label="Department" value={filters.departmentId} onChange={(e) => set('departmentId')(e.target.value)}>
            <option value="">All departments</option>
            {options.data.departments.map((d) => (
              <option key={d.id} value={d.id}>
                {d.name}
              </option>
            ))}
          </Select>
        )}
        {options?.data.branches.length > 0 && (
          <Select aria-label="Branch" value={filters.branchId} onChange={(e) => set('branchId')(e.target.value)}>
            <option value="">All branches</option>
            {options.data.branches.map((b) => (
              <option key={b.id} value={b.id}>
                {b.name}
              </option>
            ))}
          </Select>
        )}
        <Can permission="attendance.export">
          <Button variant="outline" className="sm:ml-auto" onClick={onExport} loading={exporting}>
            <FileSpreadsheet /> Export to Excel
          </Button>
        </Can>
      </div>

      {isLoading ? (
        <Skeleton className="h-96" />
      ) : isError ? (
        <EmptyState title="Could not load the register" action={<Button variant="outline" onClick={() => refetch()}>Try again</Button>} />
      ) : register.rows.length === 0 ? (
        <EmptyState icon={Users} title={filtered ? 'No matches' : 'No employees yet'} description={filtered ? 'Try different filters.' : 'Employees appear here once they accept their invite.'} />
      ) : (
        <Card className="overflow-x-auto">
          <table className="border-collapse text-xs">
            <thead className="border-b text-muted-foreground">
              <tr>
                <th className="sticky left-0 z-10 min-w-36 bg-card px-3 py-2 text-left font-medium sm:min-w-48">Employee</th>
                {register.days.map((d) => (
                  <th key={d} title={register.holidays[d] || WEEKDAYS[weekdayOf(d)]} className={cn('min-w-8 px-0.5 py-2 text-center font-medium', d === register.today && 'text-primary')}>
                    <span className="block">{Number(d.slice(8))}</span>
                    <span className="block font-normal">{WEEKDAYS[weekdayOf(d)].slice(0, 2)}</span>
                  </th>
                ))}
                {COLUMNS.map(([key, label]) => (
                  <th key={key} className="px-2 py-2 text-right font-medium">
                    {label}
                  </th>
                ))}
                <th className="px-3 py-2 text-right font-medium">Hours</th>
              </tr>
            </thead>
            <tbody className="divide-y">
              {register.rows.map(({ user: person, cells, totals }) => (
                <tr key={person.id}>
                  <th scope="row" className="sticky left-0 z-10 max-w-36 bg-card px-3 py-1.5 text-left font-normal sm:max-w-48">
                    <span className="block truncate text-sm font-medium">{person.name}</span>
                    <span className="block truncate text-muted-foreground">{[person.employeeCode, person.department].filter(Boolean).join(' · ')}</span>
                  </th>
                  {cells.map((cell) => {
                    const about = describeDay(cell);
                    const look = cn('relative mx-auto flex h-7 w-7 items-center justify-center rounded font-medium', CELL_TONE[cell.status]);
                    const face = (
                      <>
                        {cell.status ? ATTENDANCE_STATUS[cell.status].short : ''}
                        {cell.late && <span className="absolute right-0.5 top-0.5 size-1.5 rounded-full bg-amber-500" />}
                      </>
                    );
                    return (
                      <td key={cell.date} className="p-0.5">
                        {editable(person, cell) ? (
                          <button
                            type="button"
                            title={about}
                            aria-label={`Edit ${person.name}, ${formatDay(cell.date)}: ${about}`}
                            onClick={() => setEditing({ person, cell })}
                            className={cn(look, 'hover:ring-1 hover:ring-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring')}
                          >
                            {face}
                          </button>
                        ) : (
                          <span title={about} className={look}>
                            {face}
                          </span>
                        )}
                      </td>
                    );
                  })}
                  {COLUMNS.map(([key]) => (
                    <td key={key} className="px-2 text-right tabular-nums">
                      {totals[key]}
                    </td>
                  ))}
                  <td className="whitespace-nowrap px-3 text-right tabular-nums">{formatMinutes(totals.workedMinutes)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
      )}
      <p className="text-xs text-muted-foreground">
        {Object.values(ATTENDANCE_STATUS)
          .map((s) => `${s.short} ${s.label.toLowerCase()}`)
          .join(', ')}
        . A dot marks a late arrival.{can('attendance.edit') && ' Choose a day to change it.'}
      </p>
      {editing && <EditDayDialog {...editing} onClose={() => setEditing(null)} />}
    </div>
  );
}
