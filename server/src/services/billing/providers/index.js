import { env } from '../../../config/env.js';
import { ApiError } from '../../../utils/ApiError.js';
import { settings } from '../../settings.service.js';
import { mockProvider } from './mock.js';
import { razorpayProvider } from './razorpay.js';

const providers = { mock: mockProvider, razorpay: razorpayProvider };

/** Active provider. A Stripe provider only needs the same 5 methods. */
export function getProvider(name = settings().payments.provider) {
  if (name === 'mock' && env.isProd) {
    throw new ApiError(503, 'Online payments are not set up yet. Please contact support.', { code: 'GATEWAY_NOT_CONFIGURED' });
  }
  return providers[name];
}

/** Browser-safe gateway config. Never throws, so the billing page works before keys are set. */
export function gatewayConfig() {
  const { provider } = settings().payments;
  return provider === 'mock' && env.isProd ? { provider: null } : providers[provider].publicConfig();
}
