import { useAuthStore } from '@/stores/auth';

/** Check permission keys / module keys against the current session. */
export function usePermission() {
  const permissions = useAuthStore((s) => s.permissions);
  const modules = useAuthStore((s) => s.modules);
  const role = useAuthStore((s) => s.user?.role);

  const can = (perm) => {
    if (!perm) return true;
    const list = Array.isArray(perm) ? perm : [perm];
    return list.every((p) => permissions.includes(p));
  };
  const canAny = (perms = []) => perms.length === 0 || perms.some((p) => permissions.includes(p));
  const hasModule = (m) => !m || role === 'admin' || modules.includes(m);

  return { can, canAny, hasModule, role };
}
