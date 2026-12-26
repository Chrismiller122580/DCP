import { describe, it, before, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { resetTradingMemoryForTests, setTrading, getTrading } from './tradingStore';
import { generateEnvelope, loadPublicKey } from './signer/key';
import { loadMemberEnvelope } from './signer/memberKey';
import { setLedgerFetchForTests } from './ledgerAccount';
import { setXamanFetchForTests } from './xaman';
import { issueMemberSession, MEMBER_SESSION_COOKIE } from './memberSession';
import { loadMemberAutoConfig, memberRegularKeyPayloadKey, OWNER_TRADING_KEYS } from './memberAuto';
import { adminPayloadHasSecrets } from './adminMembers';
import { deskModeFromEnv } from './desk/mode';
import {
  clearPersistedRegularKeyQr,
  loadPersistedRegularKeyQr,
  needsRegularKeyOnboarding,
  persistRegularKeyQr,
  REGULAR_KEY_QR_STORAGE_KEY,
  regularKeyOnboardingFallbackNote,
  regularKeyUuidFromSearch,
  XRPL_SERVICES_TOOLS_URL,
} from './memberRegularKeyOnboarding';

const MEMBER_ID = 'memberid0001';
const MEMBER_WALLET = 'rHb9CJAWyB4rj91VRWn96DkukG4bwdtyTh';
const OTHER_WALLET = 'rPT1Sjq2YGrBMTttX4GZHjKu9dyfzbpAYe';
const OWNER_WALLET = 'rNBYkS1ZHSekLLoFHGAvbTtgAaXXi9Fm71';
const EMAIL = 'trader@example.com';

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
}

function req(path: string, init?: RequestInit) {
  return new Request('http://localhost' + path, init);
}

function sessionCookie() {
  const token = issueMemberSession({ id: MEMBER_ID, wallet: MEMBER_WALLET, email: EMAIL });
  return MEMBER_SESSION_COOKIE + '=' + token;
}

async function seedDesk() {
  await setTrading('positions', [{ token: 'OWNERPOS' }]);
  await setTrading('status', { owner: true, mode: 'shadow' });
  await setTrading('buy-limits', { maxHoldings: 4 });
  await setTrading('desk-mode', 'shadow');
  await setTrading('public-desk', {
    feePct: 1,
    feeWallet: OWNER_WALLET,
    adminCode: 'ADMIN1',
    xamanKey: 'xaman-key',
    xamanSecret: 'xaman-secret',
    members: [{
      id: MEMBER_ID,
      name: 'Trader',
      email: EMAIL,
      wallet: MEMBER_WALLET,
      code: 'TRADE1',
      referredBy: null,
      token: 'existing-member-token-value-0001',
      createdAt: '2026-12-20T00:00:00.000Z',
    }],
  });
}

async function ownerSnapshot() {
  const snap: Record<string, unknown> = {};
  for (const key of OWNER_TRADING_KEYS) snap[key] = await getTrading(key, null);
  snap.key_envelope = await getTrading('key_envelope', null);
  snap['desk-mode'] = await getTrading('desk-mode', null);
  return snap;
}

function memoryStorage() {
  const data = new Map<string, string>();
  return {
    getItem(key: string) { return data.has(key) ? data.get(key)! : null; },
    setItem(key: string, value: string) { data.set(key, value); },
    removeItem(key: string) { data.delete(key); },
  };
}

describe('RegularKey onboarding helpers', () => {
  it('treats a missing regularKeyVerifiedAt as needing onboarding', () => {
    assert.equal(needsRegularKeyOnboarding({ regularKeyVerifiedAt: null }), true);
    assert.equal(needsRegularKeyOnboarding({ regularKeyVerifiedAt: '' }), true);
    assert.equal(needsRegularKeyOnboarding({ regularKeyVerifiedAt: '2026-12-26T00:00:00.000Z' }), false);
  });

  it('persists and restores a RegularKey QR without secrets', () => {
    const storage = memoryStorage();
    persistRegularKeyQr(storage, {
      uuid: 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee',
      url: 'https://xumm.app/sign/aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee',
      qr: 'https://xumm.app/qr/aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee.png',
      regularKey: OTHER_WALLET,
      createdAt: '2026-12-26T00:00:00.000Z',
    });
    const loaded = loadPersistedRegularKeyQr(storage);
    assert.equal(loaded?.uuid, 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee');
    assert.equal(loaded?.regularKey, OTHER_WALLET);
    assert.equal(JSON.stringify(loaded).includes('seed'), false);
    clearPersistedRegularKeyQr(storage);
    assert.equal(loadPersistedRegularKeyQr(storage), null);
    assert.equal(storage.getItem(REGULAR_KEY_QR_STORAGE_KEY), null);
  });

  it('reads the Xaman return uuid and mentions xrpl.services/tools', () => {
    assert.equal(regularKeyUuidFromSearch('?regularkey=abc-123'), 'abc-123');
    assert.equal(regularKeyUuidFromSearch(''), null);
    assert.match(regularKeyOnboardingFallbackNote(), /seed or private key/);
    assert.equal(XRPL_SERVICES_TOOLS_URL, 'https://xrpl.services/tools');
  });
});

describe('one-click RegularKey QR onboarding', () => {
  let regularKeyPost: (request: Request) => Promise<Response>;
  let regularKeyGet: (request: Request) => Promise<Response>;
  let verifyPost: (request: Request) => Promise<Response>;
  let autoGet: (request: Request) => Promise<Response>;

  before(async () => {
    process.env.DATABASE_URL = process.env.DATABASE_URL || 'postgresql://postgres:postgres@localhost:5432/dcp?schema=public';
    regularKeyPost = (await import('../app/api/v1/public/auto/regular-key/route')).POST;
    regularKeyGet = (await import('../app/api/v1/public/auto/regular-key/route')).GET;
    verifyPost = (await import('../app/api/v1/public/auto/verify/route')).POST;
    autoGet = (await import('../app/api/v1/public/auto/route')).GET;
  });

  beforeEach(async () => {
    resetTradingMemoryForTests();
    process.env.SIGNER_KEK = 'member-signer-kek-test';
    process.env.MEMBER_SESSION_SECRET = 'member-session-test-secret';
    delete process.env.DESK_MODE;
    delete process.env.MEMBER_FEE_PCT;
    await seedDesk();
    await generateEnvelope();
  });

  afterEach(() => {
    setLedgerFetchForTests(null);
    setXamanFetchForTests(null);
  });

  it('rejects unauthenticated RegularKey QR requests', async () => {
    const post = await regularKeyPost(req('/api/v1/public/auto/regular-key', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ action: 'set' }),
    }));
    assert.equal(post.status, 401);
    const get = await regularKeyGet(req('/api/v1/public/auto/regular-key?uuid=abc'));
    assert.equal(get.status, 401);
  });

  it('provisions a signer and returns a SetRegularKey QR in one click', async () => {
    const ownerBefore = await ownerSnapshot();
    const ownerKey = await loadPublicKey();
    const uuid = 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee';
    let posted: any = null;
    setXamanFetchForTests(async (input, init) => {
      assert.equal(String(input).endsWith('/payload'), true);
      posted = JSON.parse(String(init?.body || '{}'));
      return jsonResponse({
        uuid,
        next: { always: 'https://xumm.app/sign/' + uuid },
        refs: { qr_png: 'https://xumm.app/qr/' + uuid + '.png' },
      });
    });

    const cookie = sessionCookie();
    const res = await regularKeyPost(req('/api/v1/public/auto/regular-key', {
      method: 'POST',
      headers: { cookie, 'content-type': 'application/json' },
      body: JSON.stringify({ action: 'set' }),
    }));
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.uuid, uuid);
    assert.equal(body.url, 'https://xumm.app/sign/' + uuid);
    assert.equal(body.qr, 'https://xumm.app/qr/' + uuid + '.png');
    assert.match(body.regularKey, /^r/);
    assert.equal(body.provisioned, true);
    assert.equal(adminPayloadHasSecrets(body), false);
    assert.equal(posted.txjson.TransactionType, 'SetRegularKey');
    assert.equal(posted.txjson.Account, MEMBER_WALLET);
    assert.equal(posted.txjson.RegularKey, body.regularKey);
    assert.deepEqual(posted.options.return_url, {
      app: 'http://localhost/auto?regularkey={id}',
      web: 'http://localhost/auto?regularkey={id}',
    });

    const envelope = await loadMemberEnvelope(MEMBER_ID);
    assert.equal(envelope?.address, body.regularKey);
    assert.ok(envelope?.ct);
    assert.equal(JSON.stringify(body).includes(envelope!.ct), false);

    const stored = await getTrading(memberRegularKeyPayloadKey(MEMBER_ID), null);
    assert.equal(stored.uuid, uuid);
    assert.equal(stored.regularKey, body.regularKey);

    const snapshot = await autoGet(req('/api/v1/public/auto', { headers: { cookie } }));
    const autoBody = await snapshot.json();
    assert.equal(autoBody.signer.provisioned, true);
    assert.equal(autoBody.signer.address, body.regularKey);
    assert.equal(autoBody.config.regularKeyVerifiedAt, null);
    assert.equal(autoBody.config.enabled, false);
    assert.equal(autoBody.config.mode, 'shadow');
    assert.equal(autoBody.config.feePct, 0);

    const ownerAfter = await ownerSnapshot();
    assert.deepEqual(ownerAfter, ownerBefore);
    const ownerAgain = await loadPublicKey();
    assert.equal(ownerAgain.address, ownerKey.address);
    assert.equal(deskModeFromEnv(process.env.DESK_MODE), 'shadow');
  });

  it('provisions the signer even when Xaman is not connected', async () => {
    await setTrading('public-desk', {
      feePct: 1,
      feeWallet: OWNER_WALLET,
      adminCode: 'ADMIN1',
      xamanKey: '',
      xamanSecret: '',
      members: [{
        id: MEMBER_ID,
        name: 'Trader',
        email: EMAIL,
        wallet: MEMBER_WALLET,
        code: 'TRADE1',
        referredBy: null,
        token: 'existing-member-token-value-0001',
        createdAt: '2026-12-20T00:00:00.000Z',
      }],
    });
    const cookie = sessionCookie();
    const res = await regularKeyPost(req('/api/v1/public/auto/regular-key', {
      method: 'POST',
      headers: { cookie, 'content-type': 'application/json' },
      body: JSON.stringify({ action: 'set' }),
    }));
    assert.equal(res.status, 503);
    const body = await res.json();
    assert.equal(body.code, 'XAMAN_NOT_CONFIGURED');
    assert.match(body.regularKey, /^r/);
    const envelope = await loadMemberEnvelope(MEMBER_ID);
    assert.equal(envelope?.address, body.regularKey);
    assert.equal(JSON.stringify(body).includes(envelope!.ct), false);
    const snapshot = await autoGet(req('/api/v1/public/auto', { headers: { cookie } }));
    const autoBody = await snapshot.json();
    assert.equal(autoBody.signer.provisioned, true);
    assert.equal(autoBody.config.mode, 'shadow');
    assert.equal(autoBody.config.feePct, 0);
  });

  it('reuses an existing provisioned signer instead of rotating it', async () => {
    const cookie = sessionCookie();
    const uuid = '11111111-2222-3333-4444-555555555555';
    setXamanFetchForTests(async () => jsonResponse({
      uuid,
      next: { always: 'https://xumm.app/sign/' + uuid },
      refs: { qr_png: 'https://xumm.app/qr/' + uuid + '.png' },
    }));
    const first = await regularKeyPost(req('/api/v1/public/auto/regular-key', {
      method: 'POST',
      headers: { cookie, 'content-type': 'application/json' },
      body: JSON.stringify({ action: 'set' }),
    }));
    const firstBody = await first.json();
    const second = await regularKeyPost(req('/api/v1/public/auto/regular-key', {
      method: 'POST',
      headers: { cookie, 'content-type': 'application/json' },
      body: JSON.stringify({ action: 'set' }),
    }));
    const secondBody = await second.json();
    assert.equal(secondBody.regularKey, firstBody.regularKey);
    const envelope = await loadMemberEnvelope(MEMBER_ID);
    assert.equal(envelope?.address, firstBody.regularKey);
  });

  it('polls a pending payload, then verifies RegularKey after Xaman signs', async () => {
    const cookie = sessionCookie();
    const uuid = 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee';
    setXamanFetchForTests(async (input) => {
      const url = String(input);
      if (url.endsWith('/payload')) {
        return jsonResponse({
          uuid,
          next: { always: 'https://xumm.app/sign/' + uuid },
          refs: { qr_png: 'https://xumm.app/qr/' + uuid + '.png' },
        });
      }
      return jsonResponse({
        meta: { signed: false, resolved: false, expired: false },
      });
    });
    const created = await regularKeyPost(req('/api/v1/public/auto/regular-key', {
      method: 'POST',
      headers: { cookie, 'content-type': 'application/json' },
      body: JSON.stringify({ action: 'set' }),
    }));
    const createdBody = await created.json();

    const pending = await regularKeyGet(req('/api/v1/public/auto/regular-key?uuid=' + uuid, {
      headers: { cookie },
    }));
    assert.equal(pending.status, 200);
    const pendingBody = await pending.json();
    assert.equal(pendingBody.pending, true);
    assert.equal(pendingBody.signed, false);

    setXamanFetchForTests(async () => jsonResponse({
      meta: { signed: true, resolved: true, expired: false },
      response: { account: MEMBER_WALLET, hex: 'DEADBEEF' },
    }));
    setLedgerFetchForTests(async () => jsonResponse({
      result: { account_data: { Account: MEMBER_WALLET, Balance: '20000000', RegularKey: OTHER_WALLET } },
    }));
    const waiting = await regularKeyGet(req('/api/v1/public/auto/regular-key?uuid=' + uuid, {
      headers: { cookie },
    }));
    assert.equal(waiting.status, 200);
    const waitingBody = await waiting.json();
    assert.equal(waitingBody.pending, true);
    assert.equal(waitingBody.signed, true);
    assert.equal(waitingBody.verifying, true);

    setLedgerFetchForTests(async () => jsonResponse({
      result: { account_data: { Account: MEMBER_WALLET, Balance: '20000000', RegularKey: createdBody.regularKey } },
    }));
    const verified = await regularKeyGet(req('/api/v1/public/auto/regular-key?uuid=' + uuid, {
      headers: { cookie },
    }));
    assert.equal(verified.status, 200);
    const verifiedBody = await verified.json();
    assert.equal(verifiedBody.verified, true);
    assert.equal(verifiedBody.regularKey, createdBody.regularKey);
    assert.ok(verifiedBody.verifiedAt);
    assert.equal(verifiedBody.config.mode, 'shadow');
    assert.equal(verifiedBody.config.enabled, false);
    assert.equal(verifiedBody.config.feePct, 0);
    assert.equal(adminPayloadHasSecrets(verifiedBody), false);

    const config = await loadMemberAutoConfig(MEMBER_ID);
    assert.ok(config.regularKeyVerifiedAt);
    assert.equal(config.mode, 'shadow');
    assert.equal(config.enabled, false);
  });

  it('asks the trader to refresh an expired RegularKey QR', async () => {
    const cookie = sessionCookie();
    const uuid = 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee';
    setXamanFetchForTests(async (input) => {
      if (String(input).endsWith('/payload')) {
        return jsonResponse({
          uuid,
          next: { always: 'https://xumm.app/sign/' + uuid },
          refs: { qr_png: 'https://xumm.app/qr/' + uuid + '.png' },
        });
      }
      return jsonResponse({ meta: { signed: false, resolved: true, expired: true } });
    });
    await regularKeyPost(req('/api/v1/public/auto/regular-key', {
      method: 'POST',
      headers: { cookie, 'content-type': 'application/json' },
      body: JSON.stringify({ action: 'set' }),
    }));
    const expired = await regularKeyGet(req('/api/v1/public/auto/regular-key?uuid=' + uuid, {
      headers: { cookie },
    }));
    assert.equal(expired.status, 410);
    const expiredBody = await expired.json();
    assert.equal(expiredBody.code, 'PAYLOAD_EXPIRED');
    assert.equal(expiredBody.expired, true);
  });

  it('does not mark RegularKey verified until the ledger matches', async () => {
    const cookie = sessionCookie();
    const uuid = 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee';
    setXamanFetchForTests(async () => jsonResponse({
      uuid,
      next: { always: 'https://xumm.app/sign/' + uuid },
      refs: { qr_png: 'https://xumm.app/qr/' + uuid + '.png' },
    }));
    const created = await regularKeyPost(req('/api/v1/public/auto/regular-key', {
      method: 'POST',
      headers: { cookie, 'content-type': 'application/json' },
      body: JSON.stringify({ action: 'set' }),
    }));
    const signer = (await created.json()).regularKey;
    setLedgerFetchForTests(async () => jsonResponse({
      result: { account_data: { Account: MEMBER_WALLET, Balance: '20000000', RegularKey: OTHER_WALLET } },
    }));
    const mismatch = await verifyPost(req('/api/v1/public/auto/verify', {
      method: 'POST',
      headers: { cookie, 'content-type': 'application/json' },
      body: '{}',
    }));
    assert.equal(mismatch.status, 409);
    const mismatchBody = await mismatch.json();
    assert.equal(mismatchBody.code, 'REGULAR_KEY_MISMATCH');
    assert.equal((await loadMemberAutoConfig(MEMBER_ID)).regularKeyVerifiedAt, null);

    setLedgerFetchForTests(async () => jsonResponse({
      result: { account_data: { Account: MEMBER_WALLET, Balance: '20000000', RegularKey: signer } },
    }));
    const verified = await verifyPost(req('/api/v1/public/auto/verify', {
      method: 'POST',
      headers: { cookie, 'content-type': 'application/json' },
      body: '{}',
    }));
    assert.equal(verified.status, 200);
    const verifiedBody = await verified.json();
    assert.equal(verifiedBody.verified, true);
    assert.equal((await loadMemberAutoConfig(MEMBER_ID)).mode, 'shadow');
  });
});
