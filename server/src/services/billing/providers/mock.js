import crypto from 'node:crypto';
import { env } from '../../../config/env.js';
import { randomToken } from '../../../utils/crypto.js';

/**
 * Local stand-in for Razorpay. Same signature scheme (HMAC-SHA256 of "orderId|paymentId"),
 * so the verify/webhook code paths are identical. Disabled in production.
 */
const sign = (body) => crypto.createHmac('sha256', env.MOCK_PAYMENT_SECRET).update(body).digest('hex');

export const mockProvider = {
  name: 'mock',
  publicConfig: () => ({ provider: 'mock' }),
  async createOrder({ amount, currency, receipt }) {
    return { orderId: `order_mock_${randomToken(10)}`, amount, currency, receipt };
  },
  verifyPaymentSignature({ orderId, paymentId, signature }) {
    return typeof signature === 'string' && signature === sign(`${orderId}|${paymentId}`);
  },
  verifyWebhook(rawBody, signature) {
    return typeof signature === 'string' && signature === sign(rawBody);
  },
  async refund({ paymentId, amount }) {
    return { refundId: `rfnd_mock_${randomToken(8)}`, paymentId, amount };
  },
  /** Dev/test only: simulate the customer completing payment. */
  simulatePayment(orderId) {
    const paymentId = `pay_mock_${randomToken(10)}`;
    return { orderId, paymentId, signature: sign(`${orderId}|${paymentId}`) };
  },
  signWebhook: (rawBody) => sign(rawBody),
};
