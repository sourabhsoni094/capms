import { useState } from 'react';
import { TIMESHEET_TEAM_PERMISSIONS } from '@capms/shared';
import { usePermission } from '@/components/auth/usePermission';
import { PageHeader } from '@/components/ui/page-header';
import { TabPanel, Tabs } from '@/components/ui/tabs';
import { Approvals } from './Approvals';
import { Reports } from './Reports';
import { Week } from './Week';

export default function TimesheetPage() {
  const { canAny } = usePermission();
  const team = canAny(TIMESHEET_TEAM_PERMISSIONS);
  const [tab, setTab] = useState('week');
  return (
    <>
      <PageHeader title="Timesheet" description="What the time went on, by client and task." />
      {team && (
        <Tabs
          idBase="timesheet"
          value={tab}
          onChange={setTab}
          className="mb-6"
          tabs={[
            { value: 'week', label: 'My week' },
            { value: 'team', label: 'Team weeks' },
            { value: 'reports', label: 'Reports' },
          ]}
        />
      )}
      <TabPanel idBase="timesheet" value="week" current={tab}>
        <Week />
      </TabPanel>
      <TabPanel idBase="timesheet" value="team" current={tab}>
        <Approvals />
      </TabPanel>
      <TabPanel idBase="timesheet" value="reports" current={tab}>
        <Reports />
      </TabPanel>
    </>
  );
}
