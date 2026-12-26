import { describe, it, before, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { ADMIN_SESSION_COOKIE, authenticateAdmin, isAdmin, issueAdminSession, verifyAdminSession } from './auth';

const ADMIN_KEY = 'test-admin-api-key-value';

function req(path: string, headers: Record<string, string>, body?: unknown) {
  return new Request('http://localhost' + path, {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...headers },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

describe('admin auth', () => {
  beforeEach(() => {
    process.env.ADMIN_API_KEY = ADMIN_KEY;
    process.env.ADMIN_SESSION_SECRET = 'test-session-secret';
    delete process.env.NEXT_PUBLIC_ADMIN_API_KEY;
  });

  it('rejects Authorization Bearer temp-admin-token alone', () => {
    const request = req('/api/v1/trading/prepare', { authorization: 'Bearer temp-admin-token' });
    assert.equal(isAdmin(request), false);
    assert.equal(authenticateAdmin(request).ok, false);
  });

  it('accepts x-admin-key even when a stale Authorization header is present', () => {
    const request = req('/api/v1/trading/prepare', {
      'x-admin-key': ADMIN_KEY,
      authorization: 'Bearer temp-admin-token',
    });
    const result = authenticateAdmin(request);
    assert.equal(result.ok, true);
    assert.equal(result.method, 'x-admin-key');
  });

  it('accepts a valid signed session and rejects tampered or expired sessions', () => {
    const token = issueAdminSession('admin@example.com');
    assert.ok(verifyAdminSession(token));
    const sessionReq = req('/api/v1/trading/prepare', { authorization: 'Bearer ' + token });
    assert.equal(authenticateAdmin(sessionReq).method, 'session');

    const tampered = token.slice(0, -2) + 'xx';
    assert.equal(verifyAdminSession(tampered), null);
    assert.equal(isAdmin(req('/api/v1/trading/prepare', { authorization: 'Bearer ' + tampered })), false);

    const expired = issueAdminSession('admin@example.com', Math.floor(Date.now() / 1000) - 13 * 60 * 60);
    assert.equal(verifyAdminSession(expired), null);
    assert.equal(isAdmin(req('/api/v1/trading/prepare', { authorization: 'Bearer ' + expired })), false);
  });

  it('accepts a valid signed session cookie', () => {
    const token = issueAdminSession('admin@example.com');
    const request = req('/api/v1/admin/connections', { cookie: ADMIN_SESSION_COOKIE + '=' + token });
    const result = authenticateAdmin(request);
    assert.equal(result.ok, true);
    assert.equal(result.method, 'session');
  });

  it('does not accept NEXT_PUBLIC_ADMIN_API_KEY', () => {
    delete process.env.ADMIN_API_KEY;
    process.env.NEXT_PUBLIC_ADMIN_API_KEY = ADMIN_KEY;
    const request = req('/api/v1/trading/prepare', { 'x-admin-key': ADMIN_KEY });
    assert.equal(isAdmin(request), false);
  });
});

describe('mutating trading routes', () => {
  let preparePost: (request: Request) => Promise<Response>;
  let executePost: (request: Request) => Promise<Response>;
  let sweepPost: (request: Request) => Promise<Response>;
  let signerPost: (request: Request) => Promise<Response>;

  before(async () => {
    process.env.DATABASE_URL = process.env.DATABASE_URL || 'postgresql://postgres:postgres@localhost:5432/dcp?schema=public';
    process.env.ADMIN_API_KEY = ADMIN_KEY;
    process.env.ADMIN_SESSION_SECRET = 'test-session-secret';
    preparePost = (await import('../../app/api/v1/trading/prepare/route')).POST;
    executePost = (await import('../../app/api/v1/trading/execute/route')).POST;
    sweepPost = (await import('../../app/api/v1/trading/sweep/route')).POST;
    signerPost = (await import('../../app/api/v1/trading/signer/setup/route')).POST;
  });

  beforeEach(() => {
    process.env.ADMIN_API_KEY = ADMIN_KEY;
    process.env.ADMIN_SESSION_SECRET = 'test-session-secret';
  });

  const routeCases = (): Array<[string, (request: Request) => Promise<Response>]> => [
    ['/api/v1/trading/prepare', preparePost],
    ['/api/v1/trading/execute', executePost],
    ['/api/v1/trading/sweep', sweepPost],
    ['/api/v1/trading/signer/setup', signerPost],
  ];

  it('returns 401 for Bearer temp-admin-token alone', async () => {
    for (const [path, handler] of routeCases()) {
      const res = await handler(req(path, { authorization: 'Bearer temp-admin-token' }, { confirm: 'nope' }));
      assert.equal(res.status, 401, path);
    }
  });

  it('authorizes a valid x-admin-key with a stale Authorization header', async () => {
    for (const [path, handler] of routeCases()) {
      const res = await handler(req(path, {
        'x-admin-key': ADMIN_KEY,
        authorization: 'Bearer temp-admin-token',
      }, { type: 'playback' }));
      assert.notEqual(res.status, 401, path);
    }
  });

  it('authorizes a valid session and rejects a tampered session', async () => {
    const token = issueAdminSession('admin@example.com');
    for (const [path, handler] of routeCases()) {
      const ok = await handler(req(path, { authorization: 'Bearer ' + token }, { type: 'playback' }));
      assert.notEqual(ok.status, 401, path);

      const bad = await handler(req(path, { authorization: 'Bearer ' + token.slice(0, -2) + 'zz' }, { type: 'playback' }));
      assert.equal(bad.status, 401, path);
    }
  });

  it('/execute rejects a 0.001 XRP OfferCreate buy when amountXrp is omitted', async () => {
    const res = await executePost(req('/api/v1/trading/execute', { 'x-admin-key': ADMIN_KEY }, {
      kind: 'entry',
      source: 'panel_buy',
      tx: {
        TransactionType: 'OfferCreate',
        TakerGets: '1000',
        TakerPays: { currency: 'FUZZY', issuer: 'rIssuer', value: '1' },
      },
    }));
    assert.equal(res.status, 400);
    const body = await res.json();
    assert.equal(body.code, 'TRADE_TOO_SMALL');
  });
});
