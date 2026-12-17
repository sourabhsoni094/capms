import { create } from 'zustand';

/**
 * Auth state. The access token lives only in memory (never localStorage);
 * the refresh token is an httpOnly cookie the browser sends to /api/v1/auth.
 */
export const useAuthStore = create((set) => ({
  status: 'loading', // 'loading' | 'authenticated' | 'unauthenticated'
  accessToken: null,
  user: null,
  company: null,
  permissions: [],
  modules: [],
  impersonator: null,

  setSession: ({ accessToken, user, company, permissions, modules, impersonator }) =>
    set((s) => ({
      status: 'authenticated',
      accessToken: accessToken ?? s.accessToken,
      user,
      company: company ?? null,
      permissions: permissions ?? [],
      modules: modules ?? [],
      impersonator: impersonator ?? null,
    })),

  setUser: (user) => set({ user }),
  setAccessToken: (accessToken) => set({ accessToken }),

  clear: () =>
    set({
      status: 'unauthenticated',
      accessToken: null,
      user: null,
      company: null,
      permissions: [],
      modules: [],
      impersonator: null,
    }),
}));

export const homePathFor = (role) => ({ admin: '/admin', company: '/company', employee: '/employee' })[role] || '/login';
