import { useState } from 'react';
import { LEAVE_TEAM_PERMISSIONS } from '@capms/shared';
import { usePermission } from '@/components/auth/usePermission';
import { PageHeader } from '@/components/ui/page-header';
import { TabPanel, Tabs } from '@/components/ui/tabs';
import { useAuthStore } from '@/stores/auth';
import { Balances } from './Balances';
import { LeaveCalendar } from './LeaveCalendar';
import { MyLeave } from './MyLeave';
import { Requests } from './Requests';

export default function LeavePage() {
  const { canAny } = usePermission();
  const isOwner = useAuthStore((s) => s.user.isOwner);
  const team = canAny(LEAVE_TEAM_PERMISSIONS);
  const tabs = [
    // The owner's leave is not tracked.
    ...(isOwner ? [] : [{ value: 'mine', label: 'My leave' }]),
    ...(team ? [{ value: 'team', label: 'Team requests' }, { value: 'balances', label: 'Balances' }] : []),
    { value: 'calendar', label: 'Who is away' },
  ];
  const [tab, setTab] = useState(tabs[0].value);
  return (
    <>
      <PageHeader title="Leave" description={isOwner ? "Your team's leave." : 'Your leave, and who is away.'} />
      <Tabs idBase="leave" value={tab} onChange={setTab} tabs={tabs} className="mb-6" />
      <TabPanel idBase="leave" value="mine" current={tab}>
        <MyLeave />
      </TabPanel>
      <TabPanel idBase="leave" value="team" current={tab}>
        <Requests team />
      </TabPanel>
      <TabPanel idBase="leave" value="balances" current={tab}>
        <Balances />
      </TabPanel>
      <TabPanel idBase="leave" value="calendar" current={tab}>
        <LeaveCalendar />
      </TabPanel>
    </>
  );
}
