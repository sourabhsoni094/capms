import { lazy, Suspense, useRef, useState } from 'react';
import { Controller } from 'react-hook-form';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { DEFAULT_SHIFT, DAY_BASES, FIRM_LOGO, FIRM_NOTIFICATIONS, FIRM_SETTINGS_SCHEMAS, firmProfileSchema, WEEKDAYS } from '@capms/shared';
import { ImageIcon, Upload } from 'lucide-react';
import { toast } from 'sonner';
import { z } from 'zod';
import { usePermission } from '@/components/auth/usePermission';
import { FormCard } from '@/components/forms/FormCard';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { useConfirm } from '@/components/ui/confirm-dialog';
import { EmptyState } from '@/components/ui/empty-state';
import { Field, SelectField, SwitchField } from '@/components/ui/fields';
import { Switch, Textarea } from '@/components/ui/form-controls';
import { FormField } from '@/components/ui/form-field';
import { PageHeader } from '@/components/ui/page-header';
import { Skeleton } from '@/components/ui/skeleton';
import { TabPanel, Tabs } from '@/components/ui/tabs';
import { fieldProps } from '@/features/auth/useZodForm';
import { errorMessage } from '@/lib/api';
import { formatDay } from '@/lib/utils';
import { useAuthStore } from '@/stores/auth';
import { assetUrl } from '@/stores/settings';
import { firmApi } from './api';
import { DetailsFields, detailValues } from './DetailsFields';
import { ListManager } from './ListManager';
import { TaskColumns } from './TaskColumns';

// The text editor is large, so it loads only when this tab is opened.
const LetterTemplates = lazy(() => import('@/components/letters/LetterTemplates'));
const FIRM_LETTERS = {
  queryKey: ['firm-letter-templates'],
  list: firmApi.letters,
  update: firmApi.updateLetter,
  reset: firmApi.resetLetter,
  description: 'The wording your firm uses for letters to employees.',
  defaultLabel: 'Standard text',
};

/** The sidebar shows the firm's name and logo. */
const updateSession = (company) => useAuthStore.setState((s) => ({ company: { ...s.company, ...company } }));

function LogoCard({ logoUrl, readOnly, onChange }) {
  const input = useRef(null);
  const [busy, setBusy] = useState(false);
  const run = async (action) => {
    setBusy(true);
    try {
      const res = await action();
      onChange(res.data.logoUrl);
      toast.success(res.message);
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };
  const onPick = (e) => {
    const file = e.target.files[0];
    e.target.value = ''; // so picking the same file again still fires
    if (!file) return;
    if (file.size > FIRM_LOGO.maxMb * 1024 * 1024) toast.error(`The file is too big. The limit is ${FIRM_LOGO.maxMb} MB`);
    else run(() => firmApi.uploadLogo(file));
  };
  return (
    <Card className="max-w-3xl">
      <CardHeader>
        <CardTitle className="text-base">Logo</CardTitle>
        <CardDescription>
          Shown in the sidebar. {FIRM_LOGO.types.map((t) => t.toUpperCase()).join(', ')}, up to {FIRM_LOGO.maxMb} MB.
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-wrap items-center gap-4">
        <div className="flex h-24 w-48 items-center justify-center rounded-md border bg-white p-3">
          {logoUrl ? <img src={assetUrl(logoUrl)} alt="Your logo" className="max-h-full max-w-full object-contain" /> : <ImageIcon className="size-6 text-slate-400" aria-label="No logo uploaded" />}
        </div>
        {!readOnly && (
          <div className="flex gap-2">
            <input ref={input} type="file" hidden aria-label="Upload logo" accept=".png,.jpg,.jpeg,.webp" onChange={onPick} />
            <Button variant="outline" size="sm" onClick={() => input.current.click()} loading={busy}>
              <Upload /> {logoUrl ? 'Replace' : 'Upload'}
            </Button>
            {logoUrl && (
              <Button variant="ghost" size="sm" onClick={() => run(firmApi.removeLogo)} disabled={busy}>
                Remove
              </Button>
            )}
          </div>
        )}
      </CardContent>
    </Card>
  );
}

/** A row of toggles for a form field that holds a list of numbers. */
function PickMany({ form, name, label, hint, options }) {
  return (
    <div className="sm:col-span-2">
      <FormField label={label} id={name} hint={hint} error={form.formState.errors[name]?.message}>
        <Controller
          control={form.control}
          name={name}
          render={({ field }) => (
            <div className="flex flex-wrap gap-x-4 gap-y-2" role="group" aria-label={label}>
              {options.map(([value, text]) => (
                <label key={value} className="inline-flex cursor-pointer items-center gap-2 text-sm">
                  <input type="checkbox" className="size-4 accent-primary" checked={field.value.includes(value)} onChange={(e) => field.onChange(e.target.checked ? [...field.value, value] : field.value.filter((v) => v !== value))} />
                  {text}
                </label>
              ))}
            </div>
          )}
        />
      </FormField>
    </div>
  );
}

const ORDINALS = ['1st', '2nd', '3rd', '4th', '5th'];
const workingDays = (s) => WEEKDAYS.filter((_, i) => s.workingDays.includes(i)).map((d) => d.slice(0, 3)).join(', ');

const Shifts = () => (
  <ListManager
    kind="shift"
    description="Working hours. Anyone without a shift of their own follows the default one."
    columns={[
      {
        label: 'Hours',
        render: (s) => (
          <span className="whitespace-nowrap">
            {s.start} to {s.end} {s.isDefault && <Badge className="ml-1">Default</Badge>}
          </span>
        ),
      },
      { label: 'Working days', render: (s) => `${workingDays(s)}${s.saturdaysOff.length && s.workingDays.includes(6) ? ` (${s.saturdaysOff.map((n) => ORDINALS[n - 1]).join(', ')} Saturday off)` : ''}` },
      { label: 'Late after', render: (s) => `${s.graceMinutes} min` },
      { label: 'Employees', render: (s) => s.employees },
    ]}
    defaults={{ ...DEFAULT_SHIFT, name: '', isDefault: false }}
    emptyText={`Until you add one, everyone works ${DEFAULT_SHIFT.start} to ${DEFAULT_SHIFT.end}.`}
    fields={(form) => (
      <>
        <Field form={form} name="name" label="Name" wide autoFocus />
        <Field form={form} name="start" label="Starts" type="time" />
        <Field form={form} name="end" label="Ends" type="time" />
        <Field form={form} name="graceMinutes" label="Late after (minutes)" type="number" min={0} />
        <Field form={form} name="halfDayAfterMinutes" label="Half day if later than (minutes)" type="number" min={0} hint="0 turns this off." />
        <Field form={form} name="fullDayHours" label="Hours for a full day" type="number" step="0.5" />
        <Field form={form} name="halfDayHours" label="Hours for a half day" type="number" step="0.5" hint="Less than this is an absence." />
        <PickMany form={form} name="workingDays" label="Working days" options={WEEKDAYS.map((d, i) => [i, d.slice(0, 3)])} />
        {form.watch('workingDays').includes(6) && <PickMany form={form} name="saturdaysOff" label="Saturdays off" options={ORDINALS.map((o, i) => [i + 1, o])} />}
        <SwitchField form={form} name="isDefault" label="Default shift" />
      </>
    )}
  />
);

const Holidays = () => (
  <ListManager
    kind="holiday"
    description="Days the whole firm is closed. Nobody is marked absent on them."
    columns={[{ label: 'Date', render: (h) => formatDay(h.date) }]}
    defaults={{ name: '', date: '' }}
    emptyText="Add this year's holidays."
    fields={(form) => (
      <>
        <Field form={form} name="name" label="Name" autoFocus />
        <Field form={form} name="date" label="Date" type="date" />
      </>
    )}
  />
);

const LeaveTypes = () => (
  <ListManager
    kind="leave_type"
    description="The kinds of leave people can take, and how many days a year."
    columns={[
      { label: 'Code', render: (t) => t.code },
      { label: 'Days a year', render: (t) => t.yearlyQuota },
      { label: 'Carried forward', render: (t) => (t.carryForwardMax ? `Up to ${t.carryForwardMax}` : 'No') },
      { label: 'Pay', render: (t) => `${t.paid ? 'Paid' : 'Unpaid'}${t.encashable ? ', can be cashed in' : ''}` },
    ]}
    defaults={{ name: '', code: '', paid: true, yearlyQuota: 12, carryForwardMax: 0, encashable: false }}
    fields={(form) => (
      <>
        <Field form={form} name="name" label="Name" autoFocus />
        <Field form={form} name="code" label="Short code" className="uppercase" placeholder="CL" />
        <Field form={form} name="yearlyQuota" label="Days a year" type="number" step="0.5" min={0} />
        <Field form={form} name="carryForwardMax" label="Most days carried forward" type="number" step="0.5" min={0} />
        <SwitchField form={form} name="paid" label="Paid leave" />
        <SwitchField form={form} name="encashable" label="Unused days can be cashed in" />
      </>
    )}
  />
);

const CALC = { fixed: 'Fixed monthly amount (₹)', percent_of_basic: '% of basic', percent_of_gross: '% of gross' };

const PayComponents = () => (
  <ListManager
    kind="pay_component"
    description="What salaries are made of, besides basic. What is left of the gross becomes the special allowance (SPL)."
    columns={[
      { label: 'Code', render: (c) => c.code },
      { label: 'Type', render: (c) => <Badge variant={c.type === 'earning' ? 'success' : 'warning'}>{c.type === 'earning' ? 'Earning' : 'Deduction'}</Badge> },
      { label: 'Amount', render: (c) => (c.calc === 'fixed' ? `₹${c.value.toLocaleString('en-IN')}` : `${c.value}${CALC[c.calc]}`) },
      { label: 'In use', render: (c) => (c.isActive ? 'Yes' : 'No') },
    ]}
    defaults={{ name: '', code: '', type: 'earning', calc: 'fixed', value: 0, wageCeiling: 0, grossLimit: 0, employerValue: 0, taxable: true, isActive: true }}
    fields={(form) => (
      <>
        <Field form={form} name="name" label="Name" autoFocus />
        <Field form={form} name="code" label="Short code" className="uppercase" placeholder="HRA" />
        <SelectField form={form} name="type" label="Type" options={[['earning', 'Earning'], ['deduction', 'Deduction']]} />
        <SelectField form={form} name="calc" label="Worked out as" options={Object.entries(CALC)} />
        <Field form={form} name="value" label="Amount or percentage" type="number" step="any" min={0} />
        {form.watch('type') === 'deduction' ? (
          <>
            <Field form={form} name="employerValue" label="Employer adds (same unit)" type="number" step="any" min={0} hint="PF 12, ESI 3.25. 0 is nothing." />
            <Field form={form} name="wageCeiling" label="Counts pay up to (₹)" type="number" step="any" min={0} hint="PF 15,000. 0 is no limit." />
            <Field form={form} name="grossLimit" label="Only for gross up to (₹)" type="number" step="any" min={0} hint="ESI 21,000. 0 is everyone." />
          </>
        ) : (
          <div className="hidden sm:block" />
        )}
        <SwitchField form={form} name="taxable" label="Taxable" />
        <SwitchField form={form} name="isActive" label="In use" />
      </>
    )}
  />
);

/** The box holds one address per line; the API wants a list. */
const attendanceFormSchema = FIRM_SETTINGS_SCHEMAS.attendance.extend({
  allowedIps: z
    .string()
    .transform((v) => v.split(/[\s,]+/).filter(Boolean))
    .pipe(FIRM_SETTINGS_SCHEMAS.attendance.shape.allowedIps),
});
const attendanceValues = (a) => ({ ...a, allowedIps: a.allowedIps.join('\n') });

function AttendanceFields({ form, yourIp }) {
  const ipError = form.formState.errors.allowedIps;
  return (
    <>
      <div className="sm:col-span-2">
        <FormField id="allowedIps" label="Office network addresses" error={ipError && (ipError.message || [ipError].flat().find(Boolean)?.message || 'Check these addresses')} hint={`One per line. Leave empty to allow any network. You are on ${yourIp} now.`}>
          <Textarea {...fieldProps(form, 'allowedIps')} rows={3} placeholder="203.0.113.5" />
        </FormField>
      </div>
      <SwitchField form={form} name="captureLocation" label="Record where people clock in and out" />
      <SwitchField form={form} name="geofence" label="Only allow clocking at the office" />
      {form.watch('geofence') && <p className="text-xs text-muted-foreground sm:col-span-2">Set the latitude and longitude of each branch under Employees, Branches. Until one is set, people can clock in anywhere.</p>}
      <Field form={form} name="autoClockOutAt" label="Clock people out at" type="time" hint="For anyone who forgets. Their shift's end is recorded." />
      <Field form={form} name="correctionDays" label="Corrections allowed for (days)" type="number" min={0} hint="0 allows today only." />
    </>
  );
}

const InvoiceFields = ({ form }) => (
  <>
    <Field form={form} name="prefix" label="Invoice number prefix" className="uppercase" maxLength={4} />
    <Field form={form} name="dueDays" label="Payment due in (days)" type="number" min={0} />
    <Field form={form} name="sacCode" label="SAC code" inputMode="numeric" hint="9982 covers legal and accounting services." />
    <Field form={form} name="hourlyRate" label="Rate per hour (₹)" type="number" min={0} step="any" hint="Filled in when logged hours are billed." />
    <Field form={form} name="reminderDays" label="Remind clients every (days)" type="number" min={0} hint="Emails them about overdue invoices. 0 is never." />
    <Field form={form} name="upiId" label="UPI ID" placeholder="firm@bank" />
    <Field form={form} name="accountName" label="Account holder" />
    <Field form={form} name="accountNumber" label="Account number" inputMode="numeric" />
    <Field form={form} name="ifsc" label="IFSC" className="uppercase" />
    <Field form={form} name="bankName" label="Bank" />
    <Field form={form} name="terms" label="Terms" wide>
      <Textarea {...fieldProps(form, 'terms')} rows={3} maxLength={1000} />
    </Field>
  </>
);

const NotificationFields = ({ form }) =>
  Object.entries(FIRM_NOTIFICATIONS).map(([key, { label, to }]) => (
    <div key={key} className="sm:col-span-2">
      <Controller control={form.control} name={key} render={({ field }) => <Switch id={key} checked={field.value} onChange={field.onChange} label={label} />} />
      <p className="pl-11 text-xs text-muted-foreground">Sent to: {to}.</p>
    </div>
  ));

export default function FirmSettingsPage() {
  const qc = useQueryClient();
  const confirm = useConfirm();
  const { can, hasModule } = usePermission();
  const [tab, setTab] = useState('details');
  const letterDirty = useRef(false);
  const { data, isLoading, isError, refetch } = useQuery({ queryKey: ['firm-settings'], queryFn: firmApi.settings });

  if (isLoading) return <Skeleton className="h-[500px]" />;
  if (isError) return <EmptyState title="Could not load settings" action={<Button variant="outline" onClick={() => refetch()}>Try again</Button>} />;
  const { details, settings, yourIp } = data.data;
  const readOnly = !can('settings.edit');

  const store = (change) => qc.setQueryData(['firm-settings'], (old) => ({ ...old, data: { ...old.data, ...change(old.data) } }));
  const saveDetails = async (body) => {
    const res = await firmApi.saveDetails(body);
    store(() => ({ details: res.data }));
    qc.invalidateQueries({ queryKey: ['billing'] });
    updateSession({ name: res.data.name });
    return res;
  };
  const saveSection = (section) => async (body) => {
    const res = await firmApi.saveSettings(section, body);
    store(() => ({ settings: res.data }));
    qc.invalidateQueries({ queryKey: ['attendance', 'today'] });
    qc.invalidateQueries({ queryKey: ['task-options'] });
    return res;
  };
  const onLogo = (logoUrl) => {
    store((old) => ({ details: { ...old.details, logoUrl } }));
    updateSession({ logoUrl });
  };
  const changeTab = (next) => {
    if (!letterDirty.current) setTab(next);
    else confirm({ title: 'Leave without saving?', description: 'Your changes to this letter will be lost.', confirmLabel: 'Leave', destructive: true, onConfirm: () => setTab(next) });
  };
  const tabs = [
    ['details', 'Firm details'],
    ['shifts', 'Shifts'],
    ['holidays', 'Holidays'],
    ...(hasModule('attendance') ? [['attendance', 'Attendance']] : []),
    ...(hasModule('leave') ? [['leave', 'Leave types']] : []),
    ...(hasModule('tasks') ? [['tasks', 'Workboard']] : []),
    ...(hasModule('payroll') ? [['pay', 'Pay components']] : []),
    ...(hasModule('billing') ? [['invoice', 'Invoices']] : []),
    ...(hasModule('letters') && can('letters.edit') ? [['letters', 'Letters']] : []),
    ['notifications', 'Notifications'],
  ].map(([value, label]) => ({ value, label }));
  const panel = (value, children) => (
    <TabPanel idBase="firm" value={value} current={tab}>
      {children}
    </TabPanel>
  );

  return (
    <>
      <PageHeader title="Settings" description="How your firm works. Changes apply to everyone in the firm." />
      <Tabs idBase="firm" value={tab} onChange={changeTab} tabs={tabs} className="mb-6" />
      {panel(
        'details',
        <div className="space-y-6">
          <FormCard title="Firm details" description="Printed on your receipts, letters and invoices." schema={firmProfileSchema} values={detailValues(details)} save={saveDetails} valuesFrom={detailValues} readOnly={readOnly}>
            {(form) => <DetailsFields form={form} />}
          </FormCard>
          <LogoCard logoUrl={details.logoUrl} readOnly={readOnly} onChange={onLogo} />
        </div>,
      )}
      {panel('shifts', <Shifts />)}
      {panel('holidays', <Holidays />)}
      {panel(
        'attendance',
        <FormCard title="Attendance rules" description="Where and when people can clock in." schema={attendanceFormSchema} values={attendanceValues(settings.attendance)} save={saveSection('attendance')} valuesFrom={(s) => attendanceValues(s.attendance)} readOnly={readOnly}>
          {(form) => <AttendanceFields form={form} yourIp={yourIp} />}
        </FormCard>,
      )}
      {panel(
        'leave',
        <div className="space-y-6">
          <FormCard title="Leave rules" schema={FIRM_SETTINGS_SCHEMAS.leave} values={settings.leave} save={saveSection('leave')} valuesFrom={(s) => s.leave} readOnly={readOnly}>
            {(form) => (
              <>
                <SelectField form={form} name="yearStartMonth" label="Leave year" options={[[4, 'April to March'], [1, 'January to December']]} />
                <SelectField form={form} name="approvalLevels" label="Approvals needed" hint="The owner can always approve alone." options={[[1, 'One person'], [2, 'Two people']]} />
                <Field form={form} name="backdateDays" label="Can be asked for late by (days)" type="number" min={0} hint="For sick leave taken before asking." />
              </>
            )}
          </FormCard>
          <LeaveTypes />
        </div>,
      )}
      {panel('tasks', <TaskColumns settings={settings} save={saveSection('tasks')} readOnly={readOnly} />)}
      {panel(
        'pay',
        <div className="space-y-6">
          <FormCard title="Salary rules" schema={FIRM_SETTINGS_SCHEMAS.payroll} values={settings.payroll} save={saveSection('payroll')} valuesFrom={(s) => s.payroll} readOnly={readOnly}>
            {(form) => (
              <>
                <Field form={form} name="basicPercent" label="Basic (% of gross)" type="number" min={1} max={100} step="any" />
                <SelectField form={form} name="dayBasis" label="Divide a month's pay by" options={Object.entries(DAY_BASES)} />
                <SwitchField form={form} name="ctcIncludesEmployer" label="CTC includes the employer's PF and ESI" />
              </>
            )}
          </FormCard>
          <PayComponents />
        </div>,
      )}
      {panel(
        'invoice',
        <FormCard title="Invoices" description="Used on the invoices you send your clients." schema={FIRM_SETTINGS_SCHEMAS.invoice} values={settings.invoice} save={saveSection('invoice')} valuesFrom={(s) => s.invoice} readOnly={readOnly}>
          {(form) => <InvoiceFields form={form} />}
        </FormCard>,
      )}
      {panel(
        'letters',
        <Suspense fallback={<Skeleton className="h-[500px]" />}>
          <LetterTemplates source={FIRM_LETTERS} readOnly={false} dirtyRef={letterDirty} />
        </Suspense>,
      )}
      {panel(
        'notifications',
        <FormCard title="Email notifications" description="Emails your firm sends automatically." schema={FIRM_SETTINGS_SCHEMAS.notifications} values={settings.notifications} save={saveSection('notifications')} valuesFrom={(s) => s.notifications} readOnly={readOnly}>
          {(form) => <NotificationFields form={form} />}
        </FormCard>,
      )}
      {confirm.dialog}
    </>
  );
}
