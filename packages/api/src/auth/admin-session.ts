import { createHash, createHmac, timingSafeEqual } from 'crypto';

const SESSION_PREFIX = 'dcp1';

function sha256(value: string): Buffer {
  return createHash('sha256').update(value).digest();
}

export function safeEqual(left: string, right: string): boolean {
  return timingSafeEqual(sha256(left), sha256(right));
}

function sessionSecret(): string | null {
  const dedicated = process.env.ADMIN_SESSION_SECRET;
  if (dedicated && dedicated.length > 0) return dedicated;
  const key = process.env.ADMIN_API_KEY;
  return key && key.length > 0 ? key : null;
}

export function verifyAdminSession(token: string, nowSec = Math.floor(Date.now() / 1000)): boolean {
  const secret = sessionSecret();
  if (!secret || !token) return false;
  const parts = token.split('.');
  if (parts.length !== 3 || parts[0] !== SESSION_PREFIX) return false;
  const [, payloadB64, sig] = parts;
  const expected = createHmac('sha256', secret).update(payloadB64).digest('base64url');
  if (!safeEqual(sig, expected)) return false;
  try {
    const payload = JSON.parse(Buffer.from(payloadB64, 'base64url').toString('utf8')) as { sub?: unknown; exp?: unknown };
    if (typeof payload.sub !== 'string' || !payload.sub) return false;
    if (typeof payload.exp !== 'number' || payload.exp <= nowSec) return false;
    return true;
  } catch {
    return false;
  }
}

export function matchesAdminApiKey(candidate: string | null | undefined): boolean {
  const expected = process.env.ADMIN_API_KEY;
  if (!expected || !candidate) return false;
  return safeEqual(candidate, expected);
}
