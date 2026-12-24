export { default } from '../server/src/vercel-handler.js';

export const config = {
  api: {
    // Keep the request stream intact for Razorpay webhook signature verification.
    bodyParser: false,
  },
};
