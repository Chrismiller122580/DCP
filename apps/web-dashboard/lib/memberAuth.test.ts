import { describe, it, before, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { resetTradingMemoryForTests, setTrading, getTrading } from './tradingStore';
import { issueMemberSession, verifyMemberSession, MEMBER_SESSION_COOKIE } from './memberSession';
import { setXamanFetchForTests } from './xaman';
import { setLedgerFetchForTests } from './ledgerAccount';
import { generateEnvelope, loadPublicKey } from './signer/key';
import { generateMemberEnvelope, loadMemberEnvelope, decryptMemberSeed } from './signer/memberKey';
import { decryptSeed } from './signer/key';
import { validateMemberSignedTx } from './signer/memberRules';
import { isCronAuthorized } from './desk/auth';
import { loadMemberAutoConfig } from './memberAuto';

const MEMBER_WALLET = 'rHb9CJAWyB4rj91VRWn96DkukG4bwdtyTh';
const OTHER_WALLET = 'rPT1Sjq2YGrBMTttX4GZHjKu9dyfzbpAYe';
const EMAIL = 'trader@example.com';

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
}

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

describe('member session cookies', () => {
  beforeEach(() => {
    process.env.MEMBER_SESSION_SECRET = 'member-session-test-secret';
    process.env.SIGNER_KEK = 'member-signer-kek-test';
  });

  it('issues a signed expiring session and rejects tampering', () => {
    const token = issueMemberSession({ id: 'abcd1234efgh', wallet: MEMBER_WALLET, email: EMAIL });
    const parsed = verifyMemberSession(token);
    assert.equal(parsed?.memberId, 'abcd1234efgh');
    assert.equal(parsed?.wallet, MEMBER_WALLET);
    assert.equal(verifyMemberSession(token.slice(0, -2) + 'zz'), null);
    const expired = issueMemberSession(
      { id: 'abcd1234efgh', wallet: MEMBER_WALLET, email: EMAIL },
      Math.floor(Date.now() / 1000) - 8 * 24 * 60 * 60,
    );
    assert.equal(verifyMemberSession(expired), null);
  });
});

describe('public join token rotation', () => {
  let joinPost: (request: Request) => Promise<Response>;

  before(async () => {
    process.env.DATABASE_URL = process.env.DATABASE_URL || 'postgresql://postgres:postgres@localhost:5432/dcp?schema=public';
    joinPost = (await import('../app/api/v1/public/join/route')).POST;
  });

  beforeEach(async () => {
    resetTradingMemoryForTests();
    await seedDesk({ id: 'memberid0001', token: 'existing-member-token-value-0001' });
  });

  it('does not rotate an existing member token on unauthenticated re-submit', async () => {
    const first = await joinPost(req('/api/v1/public/join', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ name: 'Trader', email: EMAIL, wallet: MEMBER_WALLET }),
    }));
    assert.equal(first.status, 401);
    const body = await first.json();
    assert.equal(body.code, 'SIGNIN_REQUIRED');
    const desk = await getTrading('public-desk', null);
    assert.equal(desk.members[0].token, 'existing-member-token-value-0001');
  });

  it('does not rotate an existing member token on login:true', async () => {
    const res = await joinPost(req('/api/v1/public/join', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ login: true, email: EMAIL, wallet: MEMBER_WALLET }),
    }));
    assert.equal(res.status, 401);
    const desk = await getTrading('public-desk', null);
    assert.equal(desk.members[0].token, 'existing-member-token-value-0001');
  });

  it('still creates a new desk for an unused email and wallet', async () => {
    resetTradingMemoryForTests();
    await seedDesk();
    const res = await joinPost(req('/api/v1/public/join', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ name: 'New Trader', email: 'new@example.com', wallet: OTHER_WALLET }),
    }));
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.returning, false);
    assert.ok(body.member.token);
    assert.equal(body.member.token.length, 32);
  });
});

describe('Xaman SignIn session auth', () => {
  let signinPost: (request: Request) => Promise<Response>;
  let signinGet: (request: Request) => Promise<Response>;
  let autoGet: (request: Request) => Promise<Response>;
  const uuid = '11111111-2222-3333-4444-555555555555';

  before(async () => {
    process.env.DATABASE_URL = process.env.DATABASE_URL || 'postgresql://postgres:postgres@localhost:5432/dcp?schema=public';
    process.env.MEMBER_SESSION_SECRET = 'member-session-test-secret';
    signinPost = (await import('../app/api/v1/public/auth/signin/route')).POST;
    signinGet = (await import('../app/api/v1/public/auth/signin/route')).GET;
    autoGet = (await import('../app/api/v1/public/auto/route')).GET;
  });

  beforeEach(async () => {
    resetTradingMemoryForTests();
    process.env.MEMBER_SESSION_SECRET = 'member-session-test-secret';
    await seedDesk({ id: 'memberid0001', token: 'existing-member-token-value-0001' });
  });

  afterEach(() => {
    setXamanFetchForTests(null);
  });

  it('issues an HttpOnly session only after Xaman reports the matching wallet', async () => {
    let createdPayload: any = null;
    setXamanFetchForTests(async (input, init) => {
      const url = String(input);
      if (url.endsWith('/payload')) {
        createdPayload = JSON.parse(String(init?.body || '{}'));
        return jsonResponse({
          uuid,
          next: { always: 'https://xumm.app/sign/' + uuid },
          refs: { qr_png: 'https://xumm.app/qr.png' },
        });
      }
      return jsonResponse({
        meta: { signed: true, resolved: true, expired: false },
        response: { account: MEMBER_WALLET, hex: 'DEADBEEF' },
      });
    });

    const started = await signinPost(req('/api/v1/public/auth/signin', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ email: EMAIL, wallet: MEMBER_WALLET }),
    }));
    assert.equal(started.status, 200);
    const startBody = await started.json();
    assert.equal(startBody.uuid, uuid);
    assert.deepEqual(createdPayload?.options?.return_url, {
      app: 'http://localhost/login?signin={id}',
      web: 'http://localhost/login?signin={id}',
    });

    const verified = await signinGet(req('/api/v1/public/auth/signin?uuid=' + uuid));
    assert.equal(verified.status, 200);
    const cookie = verified.headers.get('set-cookie') || '';
    assert.match(cookie, new RegExp(MEMBER_SESSION_COOKIE + '='));
    assert.match(cookie.toLowerCase(), /httponly/);

    const auto = await autoGet(req('/api/v1/public/auto', {
      headers: { cookie: cookie.split(';')[0] },
    }));
    assert.equal(auto.status, 200);
    const autoBody = await auto.json();
    assert.equal(autoBody.config.enabled, false);
    assert.equal(autoBody.config.mode, 'shadow');
    assert.equal(autoBody.config.feeModel, 'prepaid');
    assert.equal(autoBody.config.feePct, 0);
  });

  it('rejects a signed payload from a different wallet', async () => {
    setXamanFetchForTests(async (input) => {
      const url = String(input);
      if (url.endsWith('/payload')) {
        return jsonResponse({ uuid, next: { always: 'https://xumm.app/sign/' + uuid } });
      }
      return jsonResponse({
        meta: { signed: true, resolved: true, expired: false },
        response: { account: OTHER_WALLET },
      });
    });
    await signinPost(req('/api/v1/public/auth/signin', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ email: EMAIL, wallet: MEMBER_WALLET }),
    }));
    const verified = await signinGet(req('/api/v1/public/auth/signin?uuid=' + uuid));
    assert.equal(verified.status, 403);
    assert.equal(verified.headers.get('set-cookie'), null);
  });

  it('does not authorize auto-trade routes with a legacy bearer token alone', async () => {
    const auto = await autoGet(req('/api/v1/public/auto', {
      headers: { authorization: 'Bearer existing-member-token-value-0001' },
    }));
    assert.equal(auto.status, 401);
  });
});

describe('per-member signer isolation and RegularKey gating', () => {
  let autoPost: (request: Request) => Promise<Response>;
  let signerPost: (request: Request) => Promise<Response>;
  let verifyPost: (request: Request) => Promise<Response>;

  before(async () => {
    process.env.DATABASE_URL = process.env.DATABASE_URL || 'postgresql://postgres:postgres@localhost:5432/dcp?schema=public';
    autoPost = (await import('../app/api/v1/public/auto/route')).POST;
    signerPost = (await import('../app/api/v1/public/auto/signer/route')).POST;
    verifyPost = (await import('../app/api/v1/public/auto/verify/route')).POST;
  });

  beforeEach(async () => {
    resetTradingMemoryForTests();
    process.env.SIGNER_KEK = 'member-signer-kek-test';
    process.env.MEMBER_SESSION_SECRET = 'member-session-test-secret';
    await seedDesk({ id: 'memberid0001', token: 'existing-member-token-value-0001' });
  });

  afterEach(() => {
    setLedgerFetchForTests(null);
  });

  function sessionCookie() {
    const token = issueMemberSession({ id: 'memberid0001', wallet: MEMBER_WALLET, email: EMAIL });
    return MEMBER_SESSION_COOKIE + '=' + token;
  }

  it('stores a member envelope under key_envelope:<id> and leaves the owner envelope alone', async () => {
    const owner = await generateEnvelope();
    const member = await generateMemberEnvelope('memberid0001');
    assert.notEqual(member.address, owner.address);
    const ownerAgain = await loadPublicKey();
    assert.equal(ownerAgain.address, owner.address);
    const storedMember = await loadMemberEnvelope('memberid0001');
    assert.equal(storedMember?.address, member.address);
    const ownerRow = await getTrading('key_envelope', null);
    const memberRow = await getTrading('key_envelope:memberid0001', null);
    assert.equal(ownerRow.address, owner.address);
    assert.equal(memberRow.address, member.address);
    assert.throws(() => decryptSeed(storedMember!));
    const seed = decryptMemberSeed('memberid0001', storedMember!);
    assert.ok(seed.length > 0);
  });

  it('refuses enabled:true until on-ledger RegularKey matches the member signer', async () => {
    const cookie = sessionCookie();
    const provisioned = await signerPost(req('/api/v1/public/auto/signer', {
      method: 'POST',
      headers: { cookie, 'content-type': 'application/json' },
      body: '{}',
    }));
    assert.equal(provisioned.status, 200);
    const signer = await provisioned.json();

    setLedgerFetchForTests(async () => jsonResponse({
      result: { account_data: { Account: MEMBER_WALLET, Balance: '20000000', RegularKey: OTHER_WALLET } },
    }));
    const blocked = await autoPost(req('/api/v1/public/auto', {
      method: 'POST',
      headers: { cookie, 'content-type': 'application/json' },
      body: JSON.stringify({ enabled: true }),
    }));
    assert.equal(blocked.status, 409);
    const blockedBody = await blocked.json();
    assert.equal(blockedBody.code, 'REGULAR_KEY_MISMATCH');
    const stillOff = await loadMemberAutoConfig('memberid0001');
    assert.equal(stillOff.enabled, false);

    setLedgerFetchForTests(async () => jsonResponse({
      result: { account_data: { Account: MEMBER_WALLET, Balance: '20000000', RegularKey: signer.address } },
    }));
    const verified = await verifyPost(req('/api/v1/public/auto/verify', {
      method: 'POST',
      headers: { cookie, 'content-type': 'application/json' },
      body: '{}',
    }));
    assert.equal(verified.status, 200);

    const enabled = await autoPost(req('/api/v1/public/auto', {
      method: 'POST',
      headers: { cookie, 'content-type': 'application/json' },
      body: JSON.stringify({ enabled: true }),
    }));
    assert.equal(enabled.status, 200);
    const enabledBody = await enabled.json();
    assert.equal(enabledBody.config.enabled, true);
    assert.equal(enabledBody.config.mode, 'shadow');
  });
});

describe('member signer allowlist', () => {
  const limits = { wallet: MEMBER_WALLET, minTradeXrp: 25, maxTradeXrp: 400 };

  it('accepts OfferCreate and TrustSet for the member wallet', () => {
    const buy = validateMemberSignedTx({
      TransactionType: 'OfferCreate',
      Account: MEMBER_WALLET,
      TakerGets: '25000000',
      TakerPays: { currency: 'FUZZY', issuer: OTHER_WALLET, value: '100' },
    }, limits);
    assert.equal(buy.ok, true);

    const trust = validateMemberSignedTx({
      TransactionType: 'TrustSet',
      Account: MEMBER_WALLET,
    }, limits);
    assert.equal(trust.ok, true);
  });

  it('rejects Payment, SetRegularKey, AccountSet, and a mismatched Account', () => {
    for (const TransactionType of ['Payment', 'SetRegularKey', 'AccountSet']) {
      const result = validateMemberSignedTx({ TransactionType, Account: MEMBER_WALLET }, limits);
      assert.equal(result.ok, false);
      if (!result.ok) assert.equal(result.code, 'TX_TYPE_FORBIDDEN');
    }
    const mismatch = validateMemberSignedTx({
      TransactionType: 'OfferCreate',
      Account: OTHER_WALLET,
      TakerGets: '25000000',
      TakerPays: { currency: 'FUZZY', issuer: OTHER_WALLET, value: '100' },
    }, limits);
    assert.equal(mismatch.ok, false);
    if (!mismatch.ok) assert.equal(mismatch.code, 'ACCOUNT_MISMATCH');
  });

  it('enforces per-member min and max XRP trade limits', () => {
    const small = validateMemberSignedTx({
      TransactionType: 'OfferCreate',
      Account: MEMBER_WALLET,
      TakerGets: '1000000',
      TakerPays: { currency: 'FUZZY', issuer: OTHER_WALLET, value: '1' },
    }, limits);
    assert.equal(small.ok, false);
    if (!small.ok) assert.equal(small.code, 'TRADE_TOO_SMALL');

    const large = validateMemberSignedTx({
      TransactionType: 'OfferCreate',
      Account: MEMBER_WALLET,
      TakerGets: '500000000',
      TakerPays: { currency: 'FUZZY', issuer: OTHER_WALLET, value: '1' },
    }, limits);
    assert.equal(large.ok, false);
    if (!large.ok) assert.equal(large.code, 'TRADE_TOO_LARGE');

    const stopSell = validateMemberSignedTx({
      TransactionType: 'OfferCreate',
      Account: MEMBER_WALLET,
      TakerPays: '20000000',
      TakerGets: { currency: 'FUZZY', issuer: OTHER_WALLET, value: '1' },
    }, limits);
    assert.equal(stopSell.ok, true);
  });
});

describe('CRON_SECRET enforcement', () => {
  const originalNodeEnv = process.env.NODE_ENV;
  const originalVercelEnv = process.env.VERCEL_ENV;
  const originalSecret = process.env.CRON_SECRET;

  afterEach(() => {
    (process.env as Record<string, string | undefined>).NODE_ENV = originalNodeEnv;
    if (originalVercelEnv === undefined) delete process.env.VERCEL_ENV;
    else process.env.VERCEL_ENV = originalVercelEnv;
    if (originalSecret === undefined) delete process.env.CRON_SECRET;
    else process.env.CRON_SECRET = originalSecret;
  });

  it('rejects unauthenticated cron requests in production when CRON_SECRET is unset', () => {
    (process.env as Record<string, string | undefined>).NODE_ENV = 'production';
    delete process.env.CRON_SECRET;
    const request = req('/api/cron/desk');
    assert.equal(isCronAuthorized(request), false);
  });

  it('rejects a mismatched bearer token and accepts the configured secret', () => {
    (process.env as Record<string, string | undefined>).NODE_ENV = 'production';
    process.env.CRON_SECRET = 'cron-secret-value';
    assert.equal(isCronAuthorized(req('/api/cron/trade', { headers: { authorization: 'Bearer nope' } })), false);
    assert.equal(isCronAuthorized(req('/api/cron/sweep', { headers: { authorization: 'Bearer cron-secret-value' } })), true);
    assert.equal(isCronAuthorized(req('/api/cron/members', { headers: { authorization: 'Bearer cron-secret-value' } })), true);
    assert.equal(isCronAuthorized(req('/api/cron/members')), false);
  });
});
