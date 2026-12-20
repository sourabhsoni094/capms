import { usePermission } from '@/components/auth/usePermission';
import LetterTemplates from '@/components/letters/LetterTemplates';
import { settingsApi } from './api';

const PLATFORM_LETTERS = {
  queryKey: ['letter-templates'],
  list: settingsApi.letters,
  update: settingsApi.updateLetter,
  reset: settingsApi.resetLetter,
  description: 'The starting text for letters firms give their employees.',
  defaultLabel: 'Built-in text',
};

export default function LettersTab({ dirtyRef }) {
  const { can } = usePermission();
  return <LetterTemplates source={PLATFORM_LETTERS} readOnly={!can('system_settings.edit')} dirtyRef={dirtyRef} />;
}
