import crypto from 'node:crypto';
import { ApiError } from '../../../utils/ApiError.js';
import { settings } from '../../settings.service.js';

/**
 * Razorpay via its REST API (no SDK dependency). Amounts are sent in paise.
 * Docs: https://razorpay.com/docs/api/orders/ , /payments/refunds/ , webhooks validation.
 */
const API = 'https://api.razorpay.com/v1';
const keys = () => settings().payments;
const auth = () => `Basic ${Buffer.from(`${keys().keyId}:${keys().keySecret}`).toString('base64')}`;
const toPaise = (n) => Math.round(n * 100);
const hmac = (secret, body) => crypto.createHmac('sha256', secret).update(body).digest('hex');
const safeEq = (a, b) => typeof a === 'string' && typeof b === 'string' && a.length === b.length && crypto.timingSafeEqual(Buffer.from(a), Buffer.from(b));

async function call(method, path, body) {
  if (!keys().keyId || !keys().keySecret) throw ApiError.badRequest('Razorpay is not configured', { code: 'GATEWAY_NOT_CONFIGURED' });
  const res = await fetch(`${API}${path}`, {
    method,
    headers: { Authorization: auth(), 'Content-Type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(20_000),
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw new ApiError(502, json?.error?.description || 'Payment gateway error', { code: 'GATEWAY_ERROR' });
  return json;
}

export const razorpayProvider = {
  name: 'razorpay',
  publicConfig: () => ({ provider: 'razorpay', keyId: keys().keyId }),
  async createOrder({ amount, currency, receipt, notes }) {
    const o = await call('POST', '/orders', { amount: toPaise(amount), currency, receipt, notes });
    return { orderId: o.id, amount, currency, receipt };
  },
  verifyPaymentSignature({ orderId, paymentId, signature }) {
    // An empty key would make signatures forgeable.
    if (!keys().keySecret) return false;
    return safeEq(signature, hmac(keys().keySecret, `${orderId}|${paymentId}`));
  },
  verifyWebhook(rawBody, signature) {
    if (!keys().webhookSecret) return false;
    return safeEq(signature, hmac(keys().webhookSecret, rawBody));
  },
  async refund({ paymentId, amount, notes }) {
    const r = await call('POST', `/payments/${paymentId}/refund`, { amount: toPaise(amount), notes });
    return { refundId: r.id, paymentId, amount };
  },
};
