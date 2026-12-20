import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { ATTENDANCE_TEAM_PERMISSIONS } from '@capms/shared';
import { usePermission } from '@/components/auth/usePermission';
import { PageHeader } from '@/components/ui/page-header';
import { TabPanel, Tabs } from '@/components/ui/tabs';
import { useAuthStore } from '@/stores/auth';
import { attendanceApi } from './api';
import { Corrections } from './Corrections';
import { MyAttendance } from './MyAttendance';
import { Register } from './Register';

export default function AttendancePage() {
  const { can, canAny } = usePermission();
  const isOwner = useAuthStore((s) => s.user.isOwner);
  const approver = can('attendance.approve');
  const { data } = useQuery({ queryKey: ['attendance', 'today'], queryFn: attendanceApi.today });
  const tabs = [
    // The owner is not tracked, so there is nothing of their own to show.
    ...(isOwner ? [] : [{ value: 'mine', label: 'My attendance' }]),
    ...(canAny(ATTENDANCE_TEAM_PERMISSIONS) ? [{ value: 'register', label: 'Register' }] : []),
    ...(approver ? [{ value: 'team', label: 'Requests to approve', count: data?.data.pendingRequests || undefined }] : []),
    ...(isOwner ? [] : [{ value: 'requests', label: 'My corrections' }]),
  ];
  const [tab, setTab] = useState(tabs[0]?.value);

  return (
    <>
      <PageHeader title="Attendance" description={isOwner ? "Your team's working days." : 'Your working days, hours and corrections.'} />
      <Tabs idBase="attendance" value={tab} onChange={setTab} tabs={tabs} className="mb-6" />
      <TabPanel idBase="attendance" value="mine" current={tab}>
        <MyAttendance />
      </TabPanel>
      <TabPanel idBase="attendance" value="register" current={tab}>
        <Register />
      </TabPanel>
      <TabPanel idBase="attendance" value="team" current={tab}>
        <Corrections team />
      </TabPanel>
      <TabPanel idBase="attendance" value="requests" current={tab}>
        <Corrections />
      </TabPanel>
    </>
  );
}
