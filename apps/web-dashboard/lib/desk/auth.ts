import { createHash, createHmac, timingSafeEqual } from 'crypto';
import { NextResponse } from 'next/server';

export type AdminAuthMethod = 'x-admin-key' | 'session';

export type AdminAuthResult =
  | { ok: true; method: AdminAuthMethod }
  | { ok: false; method: null };

export const ADMIN_SESSION_COOKIE = 'dcp_admin_session';
export const ADMIN_SESSION_TTL_SEC = 12 * 60 * 60;
const SESSION_TTL_SEC = ADMIN_SESSION_TTL_SEC;
const SESSION_PREFIX = 'dcp1';

function sha256(value: string): Buffer {
  return createHash('sha256').update(value).digest();
}

export function safeEqual(left: string, right: string): boolean {
  return timingSafeEqual(sha256(left), sha256(right));
}

function adminApiKey(): string | null {
  const key = process.env.ADMIN_API_KEY;
  return key && key.length > 0 ? key : null;
}

function sessionSecret(): string | null {
  const dedicated = process.env.ADMIN_SESSION_SECRET;
  if (dedicated && dedicated.length > 0) return dedicated;
  return adminApiKey();
}

function bearerToken(request: Request): string {
  const auth = request.headers.get('authorization') || '';
  if (!auth.toLowerCase().startsWith('bearer ')) return '';
  return auth.slice(7).trim();
}

function queryToken(request: Request): string {
  try {
    return new URL(request.url).searchParams.get('token') || '';
  } catch {
    return '';
  }
}

function readCookie(request: Request, name: string): string {
  const header = request.headers.get('cookie') || '';
  for (const part of header.split(';')) {
    const trimmed = part.trim();
    if (!trimmed) continue;
    const eq = trimmed.indexOf('=');
    if (eq <= 0) continue;
    if (trimmed.slice(0, eq) === name) {
      try {
        return decodeURIComponent(trimmed.slice(eq + 1));
      } catch {
        return trimmed.slice(eq + 1);
      }
    }
  }
  return '';
}

export function readAdminSessionCookie(request: Request): string {
  return readCookie(request, ADMIN_SESSION_COOKIE);
}

function cookieSecure(): boolean {
  return process.env.NODE_ENV === 'production' || process.env.VERCEL_ENV === 'production';
}

export function applyAdminSessionCookie(response: NextResponse, token: string): NextResponse {
  response.cookies.set(ADMIN_SESSION_COOKIE, token, {
    httpOnly: true,
    secure: cookieSecure(),
    sameSite: 'lax',
    path: '/',
    maxAge: ADMIN_SESSION_TTL_SEC,
  });
  return response;
}

export function clearAdminSessionCookie(response: NextResponse): NextResponse {
  response.cookies.set(ADMIN_SESSION_COOKIE, '', {
    httpOnly: true,
    secure: cookieSecure(),
    sameSite: 'lax',
    path: '/',
    maxAge: 0,
  });
  return response;
}

function b64url(input: Buffer | string): string {
  const buf = typeof input === 'string' ? Buffer.from(input) : input;
  return buf.toString('base64url');
}

function signPayload(payloadB64: string, secret: string): string {
  return createHmac('sha256', secret).update(payloadB64).digest('base64url');
}

export function issueAdminSession(email: string, nowSec = Math.floor(Date.now() / 1000)): string {
  const secret = sessionSecret();
  if (!secret) {
    throw new Error('ADMIN_SESSION_SECRET or ADMIN_API_KEY must be set to issue admin sessions');
  }
  const payloadB64 = b64url(JSON.stringify({
    sub: email,
    iat: nowSec,
    exp: nowSec + SESSION_TTL_SEC,
  }));
  return `${SESSION_PREFIX}.${payloadB64}.${signPayload(payloadB64, secret)}`;
}

export function verifyAdminSession(token: string, nowSec = Math.floor(Date.now() / 1000)): { email: string } | null {
  const secret = sessionSecret();
  if (!secret || !token) return null;
  const parts = token.split('.');
  if (parts.length !== 3 || parts[0] !== SESSION_PREFIX) return null;
  const [, payloadB64, sig] = parts;
  const expected = signPayload(payloadB64, secret);
  if (!safeEqual(sig, expected)) return null;
  try {
    const payload = JSON.parse(Buffer.from(payloadB64, 'base64url').toString('utf8')) as {
      sub?: unknown;
      exp?: unknown;
    };
    if (typeof payload.sub !== 'string' || !payload.sub) return null;
    if (typeof payload.exp !== 'number' || payload.exp <= nowSec) return null;
    return { email: payload.sub };
  } catch {
    return null;
  }
}

function matchesAdminApiKey(candidate: string | null): boolean {
  const expected = adminApiKey();
  if (!expected || !candidate) return false;
  return safeEqual(candidate, expected);
}

export function authenticateAdmin(request: Request): AdminAuthResult {
  const headerKey = request.headers.get('x-admin-key');
  if (matchesAdminApiKey(headerKey)) {
    return { ok: true, method: 'x-admin-key' };
  }

  const cookie = readAdminSessionCookie(request);
  if (cookie && verifyAdminSession(cookie)) {
    return { ok: true, method: 'session' };
  }

  const bearer = bearerToken(request);
  if (bearer && verifyAdminSession(bearer)) {
    return { ok: true, method: 'session' };
  }
  if (matchesAdminApiKey(bearer)) {
    return { ok: true, method: 'x-admin-key' };
  }

  const query = queryToken(request);
  if (query && verifyAdminSession(query)) {
    return { ok: true, method: 'session' };
  }

  return { ok: false, method: null };
}

export function isAdmin(request: Request): boolean {
  return authenticateAdmin(request).ok;
}

function isProductionRuntime(): boolean {
  return process.env.NODE_ENV === 'production' || process.env.VERCEL_ENV === 'production';
}

export function isCronAuthorized(request: Request): boolean {
  const auth = request.headers.get('authorization') || '';
  const cronSecret = process.env.CRON_SECRET;
  if (!cronSecret) {
    return !isProductionRuntime();
  }
  return safeEqual(auth, `Bearer ${cronSecret}`);
}

export function clientIp(request: Request): string {
  const forwarded = request.headers.get('x-forwarded-for');
  if (forwarded) return forwarded.split(',')[0].trim();
  return request.headers.get('x-real-ip') || '';
}

export function auditAdminMutation(
  request: Request,
  route: string,
  outcome: 'accept' | 'reject',
  method: AdminAuthMethod | null,
): void {
  console.info(JSON.stringify({
    ts: new Date().toISOString(),
    route,
    method: request.method,
    authMethod: method,
    ip: clientIp(request),
    userAgent: request.headers.get('user-agent') || '',
    outcome,
  }));
}

export function requireAdmin(
  request: Request,
  route: string,
  options?: { audit?: boolean },
): AdminAuthResult {
  const result = authenticateAdmin(request);
  if (options?.audit) {
    auditAdminMutation(request, route, result.ok ? 'accept' : 'reject', result.method);
  }
  return result;
}

export function hashAdminPassword(password: string): string {
  return createHash('sha256').update('dcp:' + password).digest('hex');
}

export function adminLoginConfigured(): boolean {
  return !!(process.env.ADMIN_EMAIL && process.env.ADMIN_PASSWORD);
}

export function verifyEnvAdminCredentials(email: string, password: string): boolean {
  const expectedEmail = process.env.ADMIN_EMAIL || '';
  const expectedPassword = process.env.ADMIN_PASSWORD || '';
  if (!expectedEmail || !expectedPassword) return false;
  const emailOk = safeEqual(email.trim().toLowerCase(), expectedEmail.trim().toLowerCase());
  const passwordOk = safeEqual(password, expectedPassword);
  return emailOk && passwordOk;
}
