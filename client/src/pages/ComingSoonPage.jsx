import { useLocation } from 'react-router-dom';
import { Construction } from 'lucide-react';
import { EmptyState } from '@/components/ui/empty-state';

export default function ComingSoonPage() {
  const { pathname } = useLocation();
  const name = pathname.split('/').filter(Boolean).pop()?.replace(/-/g, ' ') || 'This page';
  return (
    <EmptyState
      icon={Construction}
      title={<span className="capitalize">{name}</span>}
      description="This module is part of a later build phase and isn't available yet."
    />
  );
}
