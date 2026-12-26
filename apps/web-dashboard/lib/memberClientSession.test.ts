import { describe, it, before, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { resetTradingMemoryForTests, setTrading } from './tradingStore';
import { issueMemberSession, MEMBER_SESSION_COOKIE } from './memberSession';
import { PENDING_XAMAN_SIGNIN_KEY } from './xamanSigninPersist';
import {
  MEMBER_LOCAL_KEY,
  clearLocalMember,
  memberRequestInit,
  readLocalMember,
  resolveTradeMember,
  signOutMemberSession,
  writeLocalMember,
} from './memberClientSession';

const MEMBER_WALLET = 'rHb9CJAWyB4rj91VRWn96DkukG4bwdtyTh';
const EMAIL = 'trader@example.com';

function memoryStorage(initial?: Record<string, string>) {
  const data = new Map<string, string>(Object.entries(initial || {}));
  return {
    getItem(key: string) {
      return data.has(key) ? data.get(key)! : null;
    },
    setItem(key: string, value: string) {
      data.set(key, value);
    },
    removeItem(key: string) {
      data.delete(key);
    },
    data,
  };
}

function req(path: string, init?: RequestInit) {
  return new Request('http://localhost' + path, init);
}

describe('unified member session client helpers', () => {
  it('prefers the HttpOnly session member over localStorage on /trade', () => {
    const resolved = resolveTradeMember({
      sessionMember: { name: 'Cookie Trader', email: EMAIL, wallet: MEMBER_WALLET, code: 'TRADE1' },
      localMember: { name: 'Local Trader', email: 'other@example.com', wallet: MEMBER_WALLET, token: 'legacy' },
    });
    assert.equal(resolved.source, 'session');
    assert.equal(resolved.member?.name, 'Cookie Trader');
  });

  it('falls back to localStorage when no session cookie is present', () => {
    const storage = memoryStorage();
    writeLocalMember(storage, { name: 'Local Trader', email: EMAIL, wallet: MEMBER_WALLET, token: 'legacy-token' });
    const resolved = resolveTradeMember({
      sessionMember: null,
      localMember: readLocalMember(storage),
    });
    assert.equal(resolved.source, 'local');
    assert.equal(resolved.member?.token, 'legacy-token');
  });

  it('sends the session cookie and a legacy bearer token when both exist', () => {
    const init = memberRequestInit({ token: 'legacy-token' });
    assert.equal(init.credentials, 'include');
    assert.equal((init.headers as Record<string, string>).authorization, 'Bearer legacy-token');
  });

  it('clears localStorage and pending SignIn state on sign out', async () => {
    const local = memoryStorage({
      [MEMBER_LOCAL_KEY]: JSON.stringify({ email: EMAIL, wallet: MEMBER_WALLET }),
    });
    const session = memoryStorage({
      [PENDING_XAMAN_SIGNIN_KEY]: JSON.stringify({ uuid: '11111111-2222-3333-4444-555555555555' }),
    });
    let loggedOut = false;
    await signOutMemberSession({
      logout: async () => {
        loggedOut = true;
      },
      localStorage: local,
      sessionStorage: session,
    });
    assert.equal(loggedOut, true);
    assert.equal(local.getItem(MEMBER_LOCAL_KEY), null);
    assert.equal(session.getItem(PENDING_XAMAN_SIGNIN_KEY), null);
    clearLocalMember(local);
  });
});

describe('member logout cookie', () => {
  let logoutPost: () => Promise<Response>;
  let sessionGet: (request: Request) => Promise<Response>;
  let joinGet: (request: Request) => Promise<Response>;

  before(async () => {
    process.env.DATABASE_URL = process.env.DATABASE_URL || 'postgresql://postgres:postgres@localhost:5432/dcp?schema=public';
    process.env.MEMBER_SESSION_SECRET = 'member-session-test-secret';
    logoutPost = (await import('../app/api/v1/public/auth/logout/route')).POST;
    sessionGet = (await import('../app/api/v1/public/auth/session/route')).GET;
    joinGet = (await import('../app/api/v1/public/join/route')).GET;
  });

  beforeEach(async () => {
    resetTradingMemoryForTests();
    process.env.MEMBER_SESSION_SECRET = 'member-session-test-secret';
    await setTrading('public-desk', {
      feePct: 1,
      feeWallet: 'rNBYkS1ZHSekLLoFHGAvbTtgAaXXi9Fm71',
      adminCode: 'ADMIN1',
      xamanKey: 'xaman-key',
      xamanSecret: 'xaman-secret',
      members: [{
        id: 'memberid0001',
        name: 'Trader',
        email: EMAIL,
        wallet: MEMBER_WALLET,
        code: 'TRADE1',
        referredBy: null,
        token: 'existing-member-token-value-0001',
        createdAt: new Date().toISOString(),
      }],
    });
  });

  it('lets /trade recognize an active dcp_member_session cookie', async () => {
    const token = issueMemberSession({ id: 'memberid0001', wallet: MEMBER_WALLET, email: EMAIL });
    const cookie = MEMBER_SESSION_COOKIE + '=' + token;
    const session = await sessionGet(req('/api/v1/public/auth/session', { headers: { cookie } }));
    assert.equal(session.status, 200);
    const body = await session.json();
    assert.equal(body.member.wallet, MEMBER_WALLET);
    const join = await joinGet(req('/api/v1/public/join', { headers: { cookie } }));
    assert.equal(join.status, 200);
  });

  it('clears the HttpOnly session cookie on logout', async () => {
    const res = await logoutPost();
    assert.equal(res.status, 200);
    const cookie = res.headers.get('set-cookie') || '';
    assert.match(cookie, new RegExp(MEMBER_SESSION_COOKIE + '='));
    assert.match(cookie.toLowerCase(), /max-age=0/);
  });
});
