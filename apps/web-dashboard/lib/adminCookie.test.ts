import { describe, it, before, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import {
  ADMIN_SESSION_COOKIE,
  authenticateAdmin,
  isAdmin,
  issueAdminSession,
} from './desk/auth';

const ADMIN_KEY = 'test-admin-api-key-value';
const ADMIN_EMAIL = 'admin@example.com';
const ADMIN_PASSWORD = 'correct-horse-battery';

function req(path: string, init?: RequestInit) {
  return new Request('http://localhost' + path, init);
}

function setCookieHeader(res: Response): string {
  return res.headers.get('set-cookie') || '';
}

function cookieValue(setCookie: string, name: string): string {
  const match = setCookie.match(new RegExp('(?:^|,\\s*)' + name + '=([^;]*)'));
  return match ? decodeURIComponent(match[1]) : '';
}

describe('admin session cookie auth', () => {
  let loginPost: (request: Request) => Promise<Response>;
  let logoutPost: () => Promise<Response>;
  let sessionGet: (request: Request) => Promise<Response>;
  let connectionsGet: (request: Request) => Promise<Response>;
  let membersGet: (request: Request) => Promise<Response>;
  const originalNodeEnv = process.env.NODE_ENV;
  const originalVercelEnv = process.env.VERCEL_ENV;

  before(async () => {
    process.env.DATABASE_URL = process.env.DATABASE_URL || 'postgresql://postgres:postgres@localhost:5432/dcp?schema=public';
    loginPost = (await import('../app/api/admin/auth/login/route')).POST;
    logoutPost = (await import('../app/api/v1/admin/logout/route')).POST;
    sessionGet = (await import('../app/api/v1/admin/session/route')).GET;
    connectionsGet = (await import('../app/api/v1/admin/connections/route')).GET;
    membersGet = (await import('../app/api/v1/admin/members/route')).GET;
  });

  beforeEach(() => {
    process.env.ADMIN_API_KEY = ADMIN_KEY;
    process.env.ADMIN_SESSION_SECRET = 'test-session-secret';
    process.env.ADMIN_EMAIL = ADMIN_EMAIL;
    process.env.ADMIN_PASSWORD = ADMIN_PASSWORD;
    (process.env as Record<string, string | undefined>).NODE_ENV = 'test';
    delete process.env.VERCEL_ENV;
  });

  afterEach(() => {
    (process.env as Record<string, string | undefined>).NODE_ENV = originalNodeEnv;
    if (originalVercelEnv === undefined) delete process.env.VERCEL_ENV;
    else process.env.VERCEL_ENV = originalVercelEnv;
  });

  it('sets an HttpOnly SameSite=Lax cookie on login and does not return the token', async () => {
    const res = await loginPost(req('/api/admin/auth/login', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ email: ADMIN_EMAIL, password: ADMIN_PASSWORD }),
    }));
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.success, true);
    assert.equal(body.token, undefined);

    const cookie = setCookieHeader(res);
    assert.match(cookie, new RegExp(ADMIN_SESSION_COOKIE + '='));
    assert.match(cookie, /HttpOnly/i);
    assert.match(cookie, /SameSite=Lax/i);
    assert.match(cookie, /Path=\//i);
    assert.doesNotMatch(cookie, /(?:^|;|,)\s*Secure(?:;|,|$)/i);

    const token = cookieValue(cookie, ADMIN_SESSION_COOKIE);
    assert.ok(token);
    const authed = req('/api/v1/admin/session', { headers: { cookie: ADMIN_SESSION_COOKIE + '=' + token } });
    assert.equal(authenticateAdmin(authed).method, 'session');
  });

  it('marks the admin session cookie Secure in production', async () => {
    (process.env as Record<string, string | undefined>).NODE_ENV = 'production';
    const res = await loginPost(req('/api/admin/auth/login', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ email: ADMIN_EMAIL, password: ADMIN_PASSWORD }),
    }));
    assert.equal(res.status, 200);
    assert.match(setCookieHeader(res), /(?:^|;|,)\s*Secure(?:;|,|$)/i);
  });

  it('authorizes admin API calls with the session cookie', async () => {
    const login = await loginPost(req('/api/admin/auth/login', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ email: ADMIN_EMAIL, password: ADMIN_PASSWORD }),
    }));
    const token = cookieValue(setCookieHeader(login), ADMIN_SESSION_COOKIE);
    const cookie = { cookie: ADMIN_SESSION_COOKIE + '=' + token };

    const session = await sessionGet(req('/api/v1/admin/session', { headers: cookie }));
    assert.equal(session.status, 200);
    const sessionBody = await session.json();
    assert.equal(sessionBody.ok, true);
    assert.equal(sessionBody.email, ADMIN_EMAIL);

    const connections = await connectionsGet(req('/api/v1/admin/connections', { headers: cookie }));
    assert.equal(connections.status, 200);

    const members = await membersGet(req('/api/v1/admin/members', { headers: cookie }));
    assert.equal(members.status, 200);
  });

  it('returns 401 for unauthenticated admin API calls', async () => {
    const session = await sessionGet(req('/api/v1/admin/session'));
    assert.equal(session.status, 401);
    const connections = await connectionsGet(req('/api/v1/admin/connections'));
    assert.equal(connections.status, 401);
    const members = await membersGet(req('/api/v1/admin/members'));
    assert.equal(members.status, 401);
  });

  it('clears the admin session cookie on logout', async () => {
    const res = await logoutPost();
    assert.equal(res.status, 200);
    const cookie = setCookieHeader(res);
    assert.match(cookie, new RegExp(ADMIN_SESSION_COOKIE + '='));
    assert.match(cookie, /HttpOnly/i);
    assert.match(cookie, /SameSite=Lax/i);
    assert.match(cookie, /Max-Age=0/i);

    const after = await sessionGet(req('/api/v1/admin/session', {
      headers: { cookie: ADMIN_SESSION_COOKIE + '=' },
    }));
    assert.equal(after.status, 401);
  });

  it('keeps X-Admin-Key authentication for programmatic callers', async () => {
    const connections = await connectionsGet(req('/api/v1/admin/connections', {
      headers: { 'x-admin-key': ADMIN_KEY },
    }));
    assert.equal(connections.status, 200);

    const members = await membersGet(req('/api/v1/admin/members', {
      headers: { 'x-admin-key': ADMIN_KEY },
    }));
    assert.equal(members.status, 200);

    const stale = await connectionsGet(req('/api/v1/admin/connections', {
      headers: {
        'x-admin-key': ADMIN_KEY,
        authorization: 'Bearer temp-admin-token',
      },
    }));
    assert.equal(stale.status, 200);
    assert.equal(authenticateAdmin(req('/api/v1/admin/connections', {
      headers: { 'x-admin-key': ADMIN_KEY, authorization: 'Bearer temp-admin-token' },
    })).method, 'x-admin-key');
  });

  it('rejects an expired or tampered admin session cookie', () => {
    const expired = issueAdminSession(ADMIN_EMAIL, Math.floor(Date.now() / 1000) - 13 * 60 * 60);
    assert.equal(isAdmin(req('/api/v1/admin/connections', {
      headers: { cookie: ADMIN_SESSION_COOKIE + '=' + expired },
    })), false);

    const token = issueAdminSession(ADMIN_EMAIL);
    assert.equal(isAdmin(req('/api/v1/admin/connections', {
      headers: { cookie: ADMIN_SESSION_COOKIE + '=' + token.slice(0, -2) + 'zz' },
    })), false);
  });
});
