export const clientIp = (req) => req.ip || req.socket?.remoteAddress || 'unknown';
export const userAgent = (req) => (req.get('user-agent') || 'unknown').slice(0, 512);
