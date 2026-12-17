import { useNavigate } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { useAuthStore } from '@/stores/auth';
import { authApi } from './api';

export function useLogout() {
  const navigate = useNavigate();
  const qc = useQueryClient();
  return async ({ allDevices = false } = {}) => {
    try {
      if (allDevices) await authApi.logoutAll();
      else await authApi.logout();
    } catch {
      /* sign out locally regardless */
    }
    useAuthStore.getState().clear();
    qc.clear();
    navigate('/login', { replace: true });
    toast.success(allDevices ? 'Signed out from all devices' : 'Signed out');
  };
}
