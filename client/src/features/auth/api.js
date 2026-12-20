import { api } from '@/lib/api';

const data = (p) => p.then((r) => r.data);

export const authApi = {
  login: (body) => data(api.post('/auth/login', body)),
  verifyTwoFactor: (body) => data(api.post('/auth/2fa/verify', body)),
  logout: () => data(api.post('/auth/logout')),
  logoutAll: () => data(api.post('/auth/logout-all')),
  me: () => data(api.get('/auth/me')),
  register: (body) => data(api.post('/auth/register', body)),
  verifyEmail: (body) => data(api.post('/auth/verify-email', body)),
  resendVerification: (body) => data(api.post('/auth/resend-verification', body)),
  forgotPassword: (body) => data(api.post('/auth/forgot-password', body)),
  resetPassword: (body) => data(api.post('/auth/reset-password', body)),
  acceptInvite: (body) => data(api.post('/auth/accept-invite', body)),
  changePassword: (body) => data(api.post('/auth/change-password', body)),
  setTwoFactor: (body) => data(api.post('/auth/2fa', body)),
  setEmailNotifications: (email) => data(api.put('/notifications/preferences', { email })),
  loginHistory: (params) => data(api.get('/auth/login-history', { params })),
};
