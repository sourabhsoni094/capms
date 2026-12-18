import axios from 'axios';
import { useAuthStore } from '@/stores/auth';
import { useSettingsStore } from '@/stores/settings';

const baseURL = import.meta.env.VITE_API_URL || '/api/v1';

export const api = axios.create({ baseURL, withCredentials: true, timeout: 30_000 });

// Bare instance for refresh so it never goes through the 401 interceptor.
const refreshClient = axios.create({ baseURL, withCredentials: true, timeout: 15_000 });

/** App name, date format, support contacts and maintenance notice. Defaults stay if it fails. */
export const loadPublicSettings = () =>
  refreshClient.get('/settings/public', { timeout: 5_000 }).then(
    (r) => useSettingsStore.getState().apply(r.data.data),
    () => {},
  );

let refreshPromise = null;

/**
 * Exchange the refresh cookie for a new access token + session. Concurrent callers share
 * one request; across browser tabs a Web Lock serialises refreshes so two tabs never
 * present the same (rotating) refresh token, which the server would treat as theft.
 */
export function refreshSession() {
  if (refreshPromise) return refreshPromise;
  const doRefresh = () => refreshClient.post('/auth/refresh').then((r) => r.data.data);
  const run = navigator.locks?.request ? navigator.locks.request('capms-refresh', doRefresh) : doRefresh();
  refreshPromise = run
    .then((session) => {
      useAuthStore.getState().setSession(session);
      return session;
    })
    .catch((err) => {
      useAuthStore.getState().clear();
      throw err;
    })
    .finally(() => {
      refreshPromise = null;
    });
  return refreshPromise;
}

api.interceptors.request.use((config) => {
  const token = useAuthStore.getState().accessToken;
  if (token) config.headers.Authorization = `Bearer ${token}`;
  return config;
});

const RETRYABLE = new Set(['TOKEN_EXPIRED', 'TOKEN_INVALID', 'NO_TOKEN']);

api.interceptors.response.use(
  (res) => res,
  async (error) => {
    const original = error.config;
    const { status, data } = error.response || {};
    if (status === 401 && RETRYABLE.has(data?.code) && original && !original._retry) {
      original._retry = true;
      try {
        const session = await refreshSession();
        original.headers.Authorization = `Bearer ${session.accessToken}`;
        return api(original);
      } catch {
        // refreshSession cleared the store; route guards send the user to /login.
      }
    }
    // Account or firm switched off mid-session: sign out locally.
    if (status === 403 && ['USER_INACTIVE', 'COMPANY_SUSPENDED', 'COMPANY_MISSING'].includes(data?.code)) {
      useAuthStore.getState().clear();
    }
    // Maintenance started mid-session: back to the sign-in page, which shows the notice.
    if (data?.code === 'MAINTENANCE' && useAuthStore.getState().user?.role !== 'admin') {
      await loadPublicSettings();
      useAuthStore.getState().clear();
    }
    if (status === 403 && data?.code === 'PLAN_EXPIRED') {
      const { company, setSession, ...rest } = useAuthStore.getState();
      if (company) setSession({ ...rest, company: { ...company, accessLevel: 'billing_only' } });
    }
    return Promise.reject(error);
  },
);

/** Human-readable message from an API error. */
export function errorMessage(err, fallback = 'Something went wrong. Please try again.') {
  if (err?.response?.data?.message) return err.response.data.message;
  if (err?.code === 'ECONNABORTED') return 'The server took too long to respond.';
  if (err?.message === 'Network Error') return 'Cannot reach the server. Check your connection.';
  return fallback;
}

export const errorCode = (err) => err?.response?.data?.code;
