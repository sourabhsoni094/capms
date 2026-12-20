import { useState } from 'react';
import { PageHeader } from '@/components/ui/page-header';
import { TabPanel, Tabs } from '@/components/ui/tabs';
import { DirectoryTab } from './DirectoryTab';
import { RolesTab } from './RolesTab';
import { StaffTab } from './StaffTab';

const TABS = [
  { value: 'staff', label: 'Platform staff' },
  { value: 'roles', label: 'Roles' },
  { value: 'directory', label: 'All firm users' },
];

export default function UsersPage() {
  const [tab, setTab] = useState('staff');
  return (
    <>
      <PageHeader title="Users & Roles" description="People who can sign in as admins and what they can do, plus a directory of users at every firm." />
      <Tabs idBase="users" value={tab} onChange={setTab} tabs={TABS} className="mb-6" />
      <TabPanel idBase="users" value="staff" current={tab}>
        <StaffTab />
      </TabPanel>
      <TabPanel idBase="users" value="roles" current={tab}>
        <RolesTab />
      </TabPanel>
      <TabPanel idBase="users" value="directory" current={tab}>
        <DirectoryTab />
      </TabPanel>
    </>
  );
}
