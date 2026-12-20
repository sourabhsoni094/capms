import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { PAY_RUN_STATUS, PAYROLL_TEAM_PERMISSIONS, payRunSchema } from '@capms/shared';
import { Plus, Wallet } from 'lucide-react';
import { Can } from '@/components/auth/Can';
import { usePermission } from '@/components/auth/usePermission';
import { FormDialog } from '@/components/forms/FormDialog';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { DataTable } from '@/components/ui/data-table';
import { EmptyState } from '@/components/ui/empty-state';
import { Field } from '@/components/ui/fields';
import { PageHeader } from '@/components/ui/page-header';
import { QueryState } from '@/components/ui/query-state';
import { TabPanel, Tabs } from '@/components/ui/tabs';
import { formatMoney, todayKey } from '@/lib/utils';
import { useAuthStore } from '@/stores/auth';
import { payrollApi, usePayrollStore } from './api';
import { MyPayslips } from './MyPayslips';

const COLUMNS = [
  {
    label: 'Month',
    render: (r) => (
      <Link to={r.id} className="font-medium hover:text-primary hover:underline">
        {r.monthText}
      </Link>
    ),
  },
  { label: 'People', right: true, from: 'sm', render: (r) => r.people },
  { label: 'Net pay', right: true, render: (r) => formatMoney(r.net) },
  { label: 'Cost to the firm', right: true, from: 'md', render: (r) => formatMoney(r.cost) },
  { label: 'Status', render: (r) => <Badge variant={r.status === 'final' ? 'success' : 'warning'}>{PAY_RUN_STATUS[r.status]}</Badge> },
];

function Runs() {
  const query = useQuery({ queryKey: ['payroll', 'runs'], queryFn: payrollApi.runs });
  return (
    <QueryState query={query} what="payroll">
      {({ data }) => (data.length ? <DataTable columns={COLUMNS} rows={data} /> : <EmptyState icon={Wallet} title="No payroll yet" description="Run a month to work out everyone's pay. Nothing is paid or sent until you say so." />)}
    </QueryState>
  );
}

export default function PayrollPage() {
  const navigate = useNavigate();
  const stored = usePayrollStore();
  const { canAny } = usePermission();
  const owner = useAuthStore((s) => s.user.isOwner);
  const team = canAny(PAYROLL_TEAM_PERMISSIONS);
  const [tab, setTab] = useState('runs');
  const [running, setRunning] = useState(false);
  return (
    <>
      <PageHeader
        title={team ? 'Payroll' : 'My payslips'}
        description={team ? 'Pay for each month, from salaries, attendance and leave.' : 'Your pay for each month.'}
        actions={
          <Can permission="payroll.generate">
            <Button onClick={() => setRunning(true)}>
              <Plus /> Run payroll
            </Button>
          </Can>
        }
      />
      {team && !owner && <Tabs idBase="payroll" value={tab} onChange={setTab} className="mb-6" tabs={[{ value: 'runs', label: 'Months' }, { value: 'mine', label: 'My payslips' }]} />}
      {team ? (
        <>
          <TabPanel idBase="payroll" value="runs" current={tab}>
            <Runs />
          </TabPanel>
          <TabPanel idBase="payroll" value="mine" current={tab}>
            <MyPayslips />
          </TabPanel>
        </>
      ) : (
        <MyPayslips />
      )}
      {running && (
        <FormDialog
          title="Run payroll"
          description="Works out a draft for everyone with a salary. If the month is not over, the days left count as worked."
          schema={payRunSchema}
          values={{ month: todayKey().slice(0, 7) }}
          save={({ month }) => payrollApi.create(month)}
          onSaved={(res) => {
            stored(res);
            navigate(res.data.id);
          }}
          onClose={() => setRunning(false)}
          submitLabel="Work it out"
          size="sm"
        >
          {(form) => <Field form={form} name="month" label="Month" type="month" max={todayKey().slice(0, 7)} wide />}
        </FormDialog>
      )}
    </>
  );
}
