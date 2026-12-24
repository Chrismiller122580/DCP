import { createHmac, randomBytes, timingSafeEqual } from 'crypto';
import { NextResponse } from 'next/server';

export const MEMBER_SESSION_COOKIE = 'dcp_member_session';
export const MEMBER_SESSION_TTL_SEC = 7 * 24 * 60 * 60;
const SESSION_PREFIX = 'dcpm1';

export type MemberSession = {
  memberId: string;
  wallet: string;
  email: string;
  exp: number;
};

function sha256Equal(left: string, right: string): boolean {
  const a = createHmac('sha256', 'dcp-member-eq').update(left).digest();
  const b = createHmac('sha256', 'dcp-member-eq').update(right).digest();
  return timingSafeEqual(a, b);
}

function sessionSecret(): string | null {
  const dedicated = process.env.MEMBER_SESSION_SECRET;
  if (dedicated && dedicated.length > 0) return dedicated;
  const kek = process.env.SIGNER_KEK;
  if (kek && kek.length > 0) return kek;
  return null;
}

function b64url(input: Buffer | string): string {
  const buf = typeof input === 'string' ? Buffer.from(input) : input;
  return buf.toString('base64url');
}

function signPayload(payloadB64: string, secret: string): string {
  return createHmac('sha256', secret).update(payloadB64).digest('base64url');
}

export function memberSessionConfigured(): boolean {
  return !!sessionSecret();
}

export function issueMemberSession(
  member: { id: string; wallet: string; email: string },
  nowSec = Math.floor(Date.now() / 1000),
): string {
  const secret = sessionSecret();
  if (!secret) {
    throw new Error('MEMBER_SESSION_SECRET or SIGNER_KEK must be set to issue member sessions');
  }
  const nonce = randomBytes(16).toString('hex');
  const payloadB64 = b64url(JSON.stringify({
    sub: member.id,
    wallet: member.wallet,
    email: member.email,
    nonce,
    iat: nowSec,
    exp: nowSec + MEMBER_SESSION_TTL_SEC,
  }));
  return `${SESSION_PREFIX}.${payloadB64}.${signPayload(payloadB64, secret)}`;
}

export function verifyMemberSession(token: string, nowSec = Math.floor(Date.now() / 1000)): MemberSession | null {
  const secret = sessionSecret();
  if (!secret || !token) return null;
  const parts = token.split('.');
  if (parts.length !== 3 || parts[0] !== SESSION_PREFIX) return null;
  const [, payloadB64, sig] = parts;
  const expected = signPayload(payloadB64, secret);
  if (!sha256Equal(sig, expected)) return null;
  try {
    const payload = JSON.parse(Buffer.from(payloadB64, 'base64url').toString('utf8')) as {
      sub?: unknown;
      wallet?: unknown;
      email?: unknown;
      exp?: unknown;
    };
    if (typeof payload.sub !== 'string' || !payload.sub) return null;
    if (typeof payload.wallet !== 'string' || !payload.wallet) return null;
    if (typeof payload.email !== 'string' || !payload.email) return null;
    if (typeof payload.exp !== 'number' || payload.exp <= nowSec) return null;
    return {
      memberId: payload.sub,
      wallet: payload.wallet,
      email: payload.email,
      exp: payload.exp,
    };
  } catch {
    return null;
  }
}

export function readCookie(request: Request, name: string): string {
  const header = request.headers.get('cookie') || '';
  for (const part of header.split(';')) {
    const trimmed = part.trim();
    if (!trimmed) continue;
    const eq = trimmed.indexOf('=');
    if (eq <= 0) continue;
    if (trimmed.slice(0, eq) === name) return decodeURIComponent(trimmed.slice(eq + 1));
  }
  return '';
}

export function readMemberSessionCookie(request: Request): string {
  return readCookie(request, MEMBER_SESSION_COOKIE);
}

function cookieSecure(): boolean {
  return process.env.NODE_ENV === 'production' || process.env.VERCEL_ENV === 'production';
}

export function applyMemberSessionCookie(response: NextResponse, token: string): NextResponse {
  response.cookies.set(MEMBER_SESSION_COOKIE, token, {
    httpOnly: true,
    secure: cookieSecure(),
    sameSite: 'lax',
    path: '/',
    maxAge: MEMBER_SESSION_TTL_SEC,
  });
  return response;
}

export function clearMemberSessionCookie(response: NextResponse): NextResponse {
  response.cookies.set(MEMBER_SESSION_COOKIE, '', {
    httpOnly: true,
    secure: cookieSecure(),
    sameSite: 'lax',
    path: '/',
    maxAge: 0,
  });
  return response;
}
