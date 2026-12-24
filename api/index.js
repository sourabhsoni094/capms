// The whole Express API as one Vercel Function. vercel.json rewrites every /api/* request here;
// Express still sees the original path, so all routes work unchanged. Vercel leaves the request
// body unread, so Express parses it itself (raw for Razorpay webhook signatures, JSON elsewhere).
export { default } from '../server/src/vercel-handler.js';
