import { toast } from 'sonner';
import { api, refreshSession } from '@/lib/api';
import { useAuthStore } from '@/stores/auth';

/**
 * View-as uses an in-memory access token only; the admin's refresh cookie is never replaced.
 * Ending it (or a reload, or token expiry) restores the admin session from that cookie.
 */
export function startImpersonation(session) {
  useAuthStore.getState().setSession(session);
}

export async function endImpersonation() {
  const companyId = useAuthStore.getState().company?.id;
  try {
    await api.post('/auth/impersonation/end');
  } catch {
    /* token may already be expired - still return to admin */
  }
  try {
    await refreshSession();
    toast.success('Returned to admin');
  } catch {
    toast.error('Your admin session has ended. Please sign in again.');
  }
  return companyId;
}
