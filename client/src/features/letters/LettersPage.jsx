import { useState } from 'react';
import { Link } from 'react-router-dom';
import { LETTER_TEAM_PERMISSIONS } from '@capms/shared';
import { Plus } from 'lucide-react';
import { usePermission } from '@/components/auth/usePermission';
import { Button } from '@/components/ui/button';
import { PageHeader } from '@/components/ui/page-header';
import { TabPanel, Tabs } from '@/components/ui/tabs';
import { useAuthStore } from '@/stores/auth';
import { MyLetters, TeamLetters } from './LetterList';

export default function LettersPage() {
  const { canAny } = usePermission();
  const owner = useAuthStore((s) => s.user.isOwner);
  const team = canAny(LETTER_TEAM_PERMISSIONS);
  const [tab, setTab] = useState('all');
  return (
    <>
      <PageHeader
        title={team ? 'Letters' : 'My letters'}
        description={team ? 'Offer, joining and experience letters, and no objection certificates.' : 'Letters your firm has sent you.'}
        actions={
          canAny(['letters.generate']) && (
            <Button asChild>
              <Link to="new">
                <Plus /> New letter
              </Link>
            </Button>
          )
        }
      />
      {team && !owner && <Tabs idBase="letters" value={tab} onChange={setTab} className="mb-6" tabs={[{ value: 'all', label: 'All letters' }, { value: 'mine', label: 'My letters' }]} />}
      {team ? (
        <>
          <TabPanel idBase="letters" value="all" current={tab}>
            <TeamLetters />
          </TabPanel>
          <TabPanel idBase="letters" value="mine" current={tab}>
            <MyLetters />
          </TabPanel>
        </>
      ) : (
        <MyLetters />
      )}
    </>
  );
}
