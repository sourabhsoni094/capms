import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { ADJUSTMENTS, PAY_RUN_STATUS, payslipSchema } from '@capms/shared';
import { ArrowLeft, Download, Landmark, Mail, Plus, RefreshCw, Trash2, TriangleAlert } from 'lucide-react';
import { useFieldArray } from 'react-hook-form';
import { toast } from 'sonner';
import { Can } from '@/components/auth/Can';
import { usePermission } from '@/components/auth/usePermission';
import { FormDialog } from '@/components/forms/FormDialog';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { useConfirm } from '@/components/ui/confirm-dialog';
import { DataTable } from '@/components/ui/data-table';
import { Dialog } from '@/components/ui/dialog';
import { EmptyState } from '@/components/ui/empty-state';
import { Field, SelectField, SwitchField } from '@/components/ui/fields';
import { QueryState } from '@/components/ui/query-state';
import { StatTiles } from '@/components/ui/stat-tiles';
import { errorMessage } from '@/lib/api';
import { downloadFile } from '@/lib/download';
import { cn, formatDateTime, formatMoney } from '@/lib/utils';
import { useAuthStore } from '@/stores/auth';
import { payrollApi, usePayrollStore } from './api';
import { downloadSlip } from './MyPayslips';
import { Breakdown } from './parts';

const kinds = Object.entries(ADJUSTMENTS).map(([k, { label }]) => [k, label]);

function Adjustments({ form, slip }) {
  const list = useFieldArray({ control: form.control, name: 'adjustments' });
  const rows = form.watch('adjustments');
  const inForm = rows.filter((a) => a.kind === 'encashment').reduce((n, a) => n + (Number(a.days) || 0), 0);
  const savedDays = slip.adjustments.reduce((n, a) => n + a.days, 0);
  const toPay = slip.encashable + savedDays - inForm;
  return (
    <div className="space-y-3 sm:col-span-2">
      <h3 className="text-sm font-semibold">One-off amounts</h3>
      {toPay > 0 && (
        <Alert title={`${toPay} day${toPay === 1 ? '' : 's'} of leave cashed in and not paid yet`}>
          <Button type="button" size="sm" variant="outline" className="mt-1" onClick={() => list.append({ kind: 'encashment', label: '', days: toPay, amount: Math.round((slip.gross / 30) * toPay) })}>
            Add {formatMoney(Math.round((slip.gross / 30) * toPay))}
          </Button>
        </Alert>
      )}
      {list.fields.map((f, i) => {
        const name = (k) => `adjustments.${i}.${k}`;
        return (
          <div key={f.id} className="flex items-start gap-2 rounded-md border p-3">
            <div className="grid flex-1 gap-3 sm:grid-cols-3">
              <SelectField form={form} name={name('kind')} label="Kind" options={kinds} />
              <Field form={form} name={name('amount')} label="Amount (₹)" type="number" min={1} step={1} />
              {rows[i]?.kind === 'encashment' ? <Field form={form} name={name('days')} label="Days" type="number" min={0} step="0.5" /> : <Field form={form} name={name('label')} label="Shown as" placeholder={ADJUSTMENTS[rows[i]?.kind]?.label} />}
            </div>
            <Button type="button" variant="ghost" size="icon" onClick={() => list.remove(i)} aria-label={`Remove amount ${i + 1}`}>
              <Trash2 className="text-destructive" />
            </Button>
          </div>
        );
      })}
      <Button type="button" variant="outline" size="sm" onClick={() => list.append({ kind: 'bonus', label: '', amount: '', days: 0 })}>
        <Plus /> Add amount
      </Button>
      <p className="text-xs text-muted-foreground">PF, ESI and other percentages are not taken from these.</p>
    </div>
  );
}

const daysText = ({ days }) => [`${days.paid} of ${days.base} days paid`, days.notEmployed > 0 && `${days.notEmployed} before joining or after leaving`, days.lop > 0 && `${days.lop} unpaid`].filter(Boolean).join(', ');

function SlipDialog({ slip, month, editable, onSaved, onClose }) {
  const [editing, setEditing] = useState(false);
  if (editing) {
    return (
      <FormDialog
        title={`Change ${slip.name}`}
        description={month}
        size="lg"
        schema={payslipSchema}
        values={{ lopDays: slip.lopDays ?? '', onHold: slip.onHold, adjustments: slip.adjustments.map(({ kind, label, amount, days }) => ({ kind, label, amount, days })) }}
        save={(body) => payrollApi.updateSlip(slip.id, body)}
        onSaved={onSaved}
        onClose={() => setEditing(false)}
      >
        {(form) => (
          <>
            <Field form={form} name="lopDays" label="Unpaid days" type="number" min={0} step="0.5" placeholder={String(slip.days.autoLop)} hint="Empty follows attendance and leave." />
            <div className="hidden sm:block" />
            <SwitchField form={form} name="onHold" label="Leave out of this month" />
            <Adjustments form={form} slip={slip} />
          </>
        )}
      </FormDialog>
    );
  }
  return (
    <Dialog
      open
      size="lg"
      onClose={onClose}
      title={slip.name}
      description={`${month}. ${daysText(slip)}`}
      footer={
        <>
          <Button variant="outline" onClick={() => downloadSlip(slip.id)}>
            <Download /> PDF
          </Button>
          {editable && <Button onClick={() => setEditing(true)}>Change</Button>}
        </>
      }
    >
      <div className="space-y-4">
        {slip.onHold && <Alert variant="warning" title="Left out of this month" />}
        {slip.issues.map((i) => (
          <Alert key={i} variant="warning" title={i} />
        ))}
        <Breakdown slip={slip} />
      </div>
    </Dialog>
  );
}

function Run({ run }) {
  const navigate = useNavigate();
  const confirm = useConfirm();
  const stored = usePayrollStore();
  const { canAny } = usePermission();
  const me = useAuthStore((s) => s.user);
  const [openId, setOpenId] = useState(null);
  const [busy, setBusy] = useState('');
  const draft = run.status === 'draft';
  const { totals } = run;
  const act = async (name, action) => {
    setBusy(name);
    try {
      toast.success(stored(await action()).message);
    } catch (err) {
      toast.error(errorMessage(err));
    }
    setBusy('');
  };
  const download = (path, name) => downloadFile(`/payroll/runs/${run.id}/${path}`, undefined, name).catch((err) => toast.error(errorMessage(err)));
  const noAccount = run.slips.filter((s) => !s.onHold && s.issues.includes('No bank account')).length;
  const ask = (title, description, confirmLabel, onConfirm, destructive) => confirm({ title, description, confirmLabel, destructive, onConfirm });
  const open = run.slips.find((s) => s.id === openId);

  const columns = [
    {
      label: 'Employee',
      render: (s) => (
        <>
          <button type="button" onClick={() => setOpenId(s.id)} className={cn('text-left font-medium hover:text-primary hover:underline', s.onHold && 'text-muted-foreground line-through')}>
            {s.name}
          </button>
          <span className="block text-xs text-muted-foreground">{s.onHold ? 'Left out' : s.code}</span>
        </>
      ),
    },
    { label: 'Days paid', right: true, from: 'sm', render: (s) => `${s.days.paid} / ${s.days.base}` },
    { label: 'Unpaid', right: true, from: 'lg', render: (s) => (s.days.lop ? `${s.days.lop}${s.lopDays === null ? '' : ' (by hand)'}` : '-') },
    { label: 'Earnings', right: true, from: 'md', render: (s) => formatMoney(s.earned) },
    { label: 'One-off', right: true, from: 'lg', render: (s) => (s.extra ? formatMoney(s.extra) : '-') },
    { label: 'Deductions', right: true, from: 'md', render: (s) => formatMoney(s.deducted) },
    {
      label: 'Net pay',
      right: true,
      render: (s) => (
        <span className="inline-flex items-center gap-1.5 font-medium">
          {s.issues.length > 0 && <TriangleAlert className="size-4 text-warning" role="img" aria-label={s.issues.join('. ')} />}
          {formatMoney(s.net)}
        </span>
      ),
    },
  ];
  return (
    <>
      <div className="mb-6 flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="flex items-center gap-2 text-xl font-semibold">
            {run.monthText} <Badge variant={draft ? 'warning' : 'success'}>{PAY_RUN_STATUS[run.status]}</Badge>
          </h1>
          <p className="text-sm text-muted-foreground">
            {draft ? 'Open a name to check it, or to add a bonus. Nobody sees this until it is final.' : `Made final by ${run.finalisedBy || 'someone who has left'} on ${formatDateTime(run.finalisedAt)}.${run.emailedAt ? ` Payslips sent on ${formatDateTime(run.emailedAt)}.` : ''}`}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Can permission="payroll.export">
            <Button variant="outline" onClick={() => download('summary', 'payroll.xlsx')}>
              <Download /> Summary
            </Button>
            {!draft && (
              <Button
                variant="outline"
                onClick={() => (noAccount ? ask('Some people have no bank account', `${noAccount} will be missing from the file. Add their accounts on the employee's Pay tab, then reopen and work the month out again.`, 'Download anyway', () => download('bank-file', 'salary.csv')) : download('bank-file', 'salary.csv'))}
              >
                <Landmark /> Bank file
              </Button>
            )}
          </Can>
          {draft && (
            <Can permission="payroll.generate">
              <Button variant="outline" loading={busy === 'refresh'} onClick={() => act('refresh', () => payrollApi.refresh(run.id))}>
                {busy !== 'refresh' && <RefreshCw />} Work out again
              </Button>
            </Can>
          )}
          <Can permission="payroll.finalise">
            {draft ? (
              <Button
                disabled={!totals.people}
                onClick={() => ask(`Finalise ${run.monthText}?`, `${totals.people} ${totals.people === 1 ? 'person gets' : 'people get'} ${formatMoney(totals.net)}. Employees can then see their payslips.`, 'Finalise', () => act('finalise', () => payrollApi.finalise(run.id)))}
              >
                Finalise
              </Button>
            ) : (
              <Button loading={busy === 'email'} onClick={() => ask('Send the payslips?', `${totals.people} ${totals.people === 1 ? 'employee gets' : 'employees get'} an email with their payslip attached.${run.emailedAt ? ' They were sent once already.' : ''}`, 'Send', () => act('email', () => payrollApi.email(run.id)))}>
                {busy !== 'email' && <Mail />} Email payslips
              </Button>
            )}
          </Can>
        </div>
      </div>
      <StatTiles
        className="mb-6"
        tiles={[
          { label: 'People', value: totals.people },
          { label: 'Earnings', value: formatMoney(totals.earned + totals.extra) },
          { label: 'Net pay', value: formatMoney(totals.net) },
          { label: 'Cost to the firm', value: formatMoney(totals.earned + totals.extra + totals.employerTotal), hint: totals.employerTotal ? `With ${formatMoney(totals.employerTotal)} employer PF and ESI` : undefined },
        ]}
      />
      {run.missing.length > 0 && (
        <Alert variant="warning" title="No salary is set for these people" className="mb-6">
          {run.missing.map((m) => m.name).join(', ')}. Add it on their Pay tab, then work the month out again.
        </Alert>
      )}
      {run.slips.length ? <DataTable columns={columns} rows={run.slips} /> : <EmptyState title="Nobody to pay" description="Set salaries on the employees' Pay tab first." />}
      <Can permission="payroll.delete">
        <div className="mt-6">
          {draft ? (
            <Button
              variant="ghost"
              className="text-destructive"
              onClick={() =>
                ask('Delete this draft?', 'Bonuses and other changes made here are lost.', 'Delete', async () => {
                  try {
                    toast.success((await payrollApi.remove(run.id)).message);
                    navigate('..', { relative: 'path', replace: true });
                    stored();
                  } catch (err) {
                    toast.error(errorMessage(err));
                  }
                }, true)
              }
            >
              Delete draft
            </Button>
          ) : (
            <Button variant="ghost" onClick={() => ask(`Reopen ${run.monthText}?`, 'Employees cannot see these payslips until it is final again.', 'Reopen', () => act('reopen', () => payrollApi.reopen(run.id)))}>
              Reopen
            </Button>
          )}
        </div>
      </Can>
      {open && (
        <SlipDialog
          key={open.id}
          slip={open}
          month={run.monthText}
          editable={draft && canAny(['payroll.create', 'payroll.generate']) && (open.userId !== me.id || me.role === 'company')}
          onSaved={stored}
          onClose={() => setOpenId(null)}
        />
      )}
      {confirm.dialog}
    </>
  );
}

export default function PayRunPage() {
  const { id } = useParams();
  const query = useQuery({ queryKey: ['payroll', 'run', id], queryFn: () => payrollApi.run(id), retry: false });
  return (
    <>
      <Link to=".." relative="path" className="mb-4 inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground">
        <ArrowLeft className="size-4" aria-hidden /> Payroll
      </Link>
      <QueryState query={query} what="this month" className="h-96">
        {({ data }) => <Run run={data} />}
      </QueryState>
    </>
  );
}
