import { api } from '@/lib/api';

const data = (p) => p.then((r) => r.data);

export const planApi = {
  state: () => data(api.get('/billing')),
  plans: () => data(api.get('/plans')),
  payments: (params) => data(api.get('/billing/payments', { params })),
  saveDetails: (body) => data(api.put('/billing/details', body)),
  quote: (body) => data(api.post('/billing/quote', body)),
  checkout: (body) => data(api.post('/billing/checkout', body)),
  verify: (body) => data(api.post('/billing/verify', body)),
  mockPay: (body) => data(api.post('/billing/mock/pay', body)),
  trial: (planId) => data(api.post('/billing/trial', { planId })),
  schedule: (body) => data(api.post('/billing/schedule-change', body)),
  unschedule: () => data(api.delete('/billing/schedule-change')),
  cancel: () => data(api.post('/billing/cancel')),
  resume: () => data(api.post('/billing/resume')),
};

let script;
function loadRazorpay() {
  script ??= new Promise((resolve, reject) => {
    const el = document.createElement('script');
    el.src = 'https://checkout.razorpay.com/v1/checkout.js';
    el.onload = resolve;
    el.onerror = () => {
      script = undefined; // so the next try loads it again
      reject(new Error('Could not open the payment page. Check your connection and try again.'));
    };
    document.head.append(el);
  });
  return script;
}

/** Opens Razorpay. Resolves with the signed payment, or null if the customer closes it. */
export async function payWithRazorpay({ gateway, orderId, amount, currency, prefill, description }, name) {
  await loadRazorpay();
  return new Promise((resolve) => {
    new window.Razorpay({
      key: gateway.keyId,
      order_id: orderId,
      amount: Math.round(amount * 100),
      currency,
      name,
      description,
      prefill,
      handler: (r) => resolve({ orderId: r.razorpay_order_id, providerPaymentId: r.razorpay_payment_id, signature: r.razorpay_signature }),
      modal: { ondismiss: () => resolve(null) },
    }).open();
  });
}
