import { env } from '../../../config/env.js';
import { mockProvider } from './mock.js';
import { razorpayProvider } from './razorpay.js';

const providers = { mock: mockProvider, razorpay: razorpayProvider };

/** Active provider. A Stripe provider only needs the same 5 methods. */
export function getProvider(name = env.PAYMENT_PROVIDER) {
  if (name === 'mock' && env.isProd) throw new Error('Mock payment provider cannot be used in production');
  return providers[name];
}
