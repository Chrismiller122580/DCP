import { describe, it, before, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { resetTradingMemoryForTests, setTrading } from './tradingStore';
import { MEMBER_SESSION_COOKIE } from './memberSession';
import {
  joinRequiresXamanSignin,
  joinResponseSetsMemberSession,
  nextJoinHandoff,
} from './joinSigninHandoff';

const MEMBER_WALLET = 'rHb9CJAWyB4rj91VRWn96DkukG4bwdtyTh';
const OTHER_WALLET = 'rPT1Sjq2YGrBMTttX4GZHjKu9dyfzbpAYe';
const EMAIL = 'trader@example.com';

function req(path: string, init?: RequestInit) {
  return new Request('http://localhost' + path, init);
}

async function seedDesk(member?: { id: string; token: string }) {
  await setTrading('public-desk', {
    feePct: 1,
    feeWallet: 'rNBYkS1ZHSekLLoFHGAvbTtgAaXXi9Fm71',
    adminCode: 'ADMIN1',
    xamanKey: 'xaman-key',
    xamanSecret: 'xaman-secret',
    members: member ? [{
      id: member.id,
      name: 'Trader',
      email: EMAIL,
      wallet: MEMBER_WALLET,
      code: 'TRADE1',
      referredBy: null,
      token: member.token,
      createdAt: new Date().toISOString(),
    }] : [],
  });
}

describe('join to Xaman SignIn handoff', () => {
  it('starts SignIn after a new desk is created', () => {
    const next = nextJoinHandoff({
      ok: true,
      status: 200,
      email: 'New@Example.com',
      wallet: OTHER_WALLET,
    });
    assert.deepEqual(next, {
      action: 'start-signin',
      email: 'new@example.com',
      wallet: OTHER_WALLET,
      reason: 'created',
    });
  });

  it('starts SignIn when the desk already exists instead of treating join as a session', () => {
    assert.equal(joinRequiresXamanSignin({ ok: false, status: 401, code: 'SIGNIN_REQUIRED' }), true);
    const next = nextJoinHandoff({
      ok: false,
      status: 401,
      code: 'SIGNIN_REQUIRED',
      error: 'This desk already exists. Sign in with Xaman to open it again.',
      email: EMAIL,
      wallet: MEMBER_WALLET,
    });
    assert.equal(next.action, 'start-signin');
    if (next.action === 'start-signin') assert.equal(next.reason, 'existing');
  });

  it('does not mint a session cookie from a join response header', () => {
    assert.equal(joinResponseSetsMemberSession(null), false);
    assert.equal(joinResponseSetsMemberSession('dcp_member_session=abc; HttpOnly'), true);
  });

  it('keeps join errors that are not a SignIn handoff', () => {
    const next = nextJoinHandoff({
      ok: false,
      status: 400,
      error: 'That referral code is not valid.',
      email: EMAIL,
      wallet: MEMBER_WALLET,
    });
    assert.deepEqual(next, { action: 'error', message: 'That referral code is not valid.' });
  });
});

describe('join API does not mint dcp_member_session', () => {
  let joinPost: (request: Request) => Promise<Response>;

  before(async () => {
    process.env.DATABASE_URL = process.env.DATABASE_URL || 'postgresql://postgres:postgres@localhost:5432/dcp?schema=public';
    process.env.MEMBER_SESSION_SECRET = 'member-session-test-secret';
    joinPost = (await import('../app/api/v1/public/join/route')).POST;
  });

  beforeEach(async () => {
    resetTradingMemoryForTests();
    await seedDesk();
  });

  it('creates a desk without setting the HttpOnly member session cookie', async () => {
    const res = await joinPost(req('/api/v1/public/join', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        name: 'New Trader',
        email: 'new@example.com',
        wallet: OTHER_WALLET,
        referredBy: 'ADMIN1',
      }),
    }));
    assert.equal(res.status, 200);
    const cookie = res.headers.get('set-cookie');
    assert.equal(joinResponseSetsMemberSession(cookie), false);
    assert.equal(Boolean(cookie && cookie.includes(MEMBER_SESSION_COOKIE)), false);
    const body = await res.json();
    assert.equal(body.member.referredBy, 'ADMIN1');
  });

  it('requires Xaman SignIn for an existing desk even when the name is omitted', async () => {
    resetTradingMemoryForTests();
    await seedDesk({ id: 'memberid0001', token: 'existing-member-token-value-0001' });
    const res = await joinPost(req('/api/v1/public/join', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ email: EMAIL, wallet: MEMBER_WALLET }),
    }));
    assert.equal(res.status, 401);
    const body = await res.json();
    assert.equal(body.code, 'SIGNIN_REQUIRED');
  });

  it('requires Xaman SignIn for an existing desk and still does not set the session cookie', async () => {
    resetTradingMemoryForTests();
    await seedDesk({ id: 'memberid0001', token: 'existing-member-token-value-0001' });
    const res = await joinPost(req('/api/v1/public/join', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ name: 'Trader', email: EMAIL, wallet: MEMBER_WALLET }),
    }));
    assert.equal(res.status, 401);
    const body = await res.json();
    assert.equal(body.code, 'SIGNIN_REQUIRED');
    assert.equal(joinResponseSetsMemberSession(res.headers.get('set-cookie')), false);
    const handoff = nextJoinHandoff({
      ok: false,
      status: res.status,
      code: body.code,
      error: body.error,
      email: EMAIL,
      wallet: MEMBER_WALLET,
    });
    assert.equal(handoff.action, 'start-signin');
  });
});
