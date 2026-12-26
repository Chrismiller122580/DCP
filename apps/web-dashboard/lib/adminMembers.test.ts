import { describe, it, before, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { resetTradingMemoryForTests, setTrading, getTrading } from './tradingStore';
import { generateEnvelope, loadPublicKey } from './signer/key';
import { loadMemberEnvelope } from './signer/memberKey';
import { setLedgerFetchForTests } from './ledgerAccount';
import { setXamanFetchForTests } from './xaman';
import { saveMemberAutoConfig, defaultMemberAutoConfig, OWNER_TRADING_KEYS, memberConfigKey, memberStatusKey } from './memberAuto';
import { issueAdminSession } from './desk/auth';
import { adminPayloadHasSecrets } from './adminMembers';

const ADMIN_KEY = 'test-admin-api-key-value';
const MEMBER_ID = 'memberid0001';
const MEMBER_WALLET = 'rHb9CJAWyB4rj91VRWn96DkukG4bwdtyTh';
const OTHER_WALLET = 'rPT1Sjq2YGrBMTttX4GZHjKu9dyfzbpAYe';
const OWNER_WALLET = 'rNBYkS1ZHSekLLoFHGAvbTtgAaXXi9Fm71';

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
}

function req(path: string, init?: RequestInit) {
  return new Request('http://localhost' + path, init);
}

function adminHeaders(extra?: Record<string, string>) {
  return { 'content-type': 'application/json', 'x-admin-key': ADMIN_KEY, ...(extra || {}) };
}

async function seedDesk() {
  await setTrading('positions', [{ token: 'OWNERPOS' }]);
  await setTrading('status', { owner: true, mode: 'shadow' });
  await setTrading('buy-limits', { maxHoldings: 4 });
  await setTrading('desk-mode', 'shadow');
  await setTrading('desk-shadow-state', { owner: true });
  await setTrading('public-desk', {
    feePct: 1,
    feeWallet: OWNER_WALLET,
    adminCode: 'ADMIN1',
    xamanKey: 'xaman-key',
    xamanSecret: 'xaman-secret',
    members: [{
      id: MEMBER_ID,
      name: 'Trader',
      email: 'trader@example.com',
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

describe('admin member onboarding helpers', () => {
  let membersGet: (request: Request) => Promise<Response>;
  let membersPost: (request: Request) => Promise<Response>;

  before(async () => {
    process.env.DATABASE_URL = process.env.DATABASE_URL || 'postgresql://postgres:postgres@localhost:5432/dcp?schema=public';
    membersGet = (await import('../app/api/v1/admin/members/route')).GET;
    membersPost = (await import('../app/api/v1/admin/members/route')).POST;
  });

  beforeEach(async () => {
    resetTradingMemoryForTests();
    process.env.ADMIN_API_KEY = ADMIN_KEY;
    process.env.ADMIN_SESSION_SECRET = 'test-session-secret';
    process.env.SIGNER_KEK = 'member-signer-kek-test';
    await seedDesk();
    await generateEnvelope();
  });

  afterEach(() => {
    setLedgerFetchForTests(null);
    setXamanFetchForTests(null);
  });

  it('rejects non-admin GET and POST', async () => {
    const get = await membersGet(req('/api/v1/admin/members'));
    assert.equal(get.status, 401);
    const post = await membersPost(req('/api/v1/admin/members', {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: 'Bearer temp-admin-token' },
      body: JSON.stringify({ memberId: MEMBER_ID, action: 'provision' }),
    }));
    assert.equal(post.status, 401);
  });

  it('returns an onboarding snapshot without writing member config or leaking secrets', async () => {
    await setTrading(memberStatusKey(MEMBER_ID), {
      enabled: false,
      mode: 'shadow',
      lastDecision: 'shadow-hold',
      at: '2026-12-25T12:00:00.000Z',
      scanCount: 3,
    });
    await setTrading(`member:${MEMBER_ID}:fees`, {
      balanceXrp: 12.5,
      feePct: 0,
      pendingTopup: null,
      entries: [],
    });

    const token = issueAdminSession('admin@example.com');
    const res = await membersGet(req('/api/v1/admin/members', {
      headers: { authorization: 'Bearer ' + token },
    }));
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(adminPayloadHasSecrets(body), false);
    assert.equal(body.members.length, 1);
    const member = body.members[0];
    assert.equal(member.id, MEMBER_ID);
    assert.equal(member.wallet, MEMBER_WALLET);
    assert.equal(member.signer.provisioned, false);
    assert.equal(member.signer.address, null);
    assert.equal(member.regularKeyVerifiedAt, null);
    assert.equal(member.autoTrade.enabled, false);
    assert.equal(member.autoTrade.mode, 'shadow');
    assert.equal(member.lastScan.decision, 'shadow-hold');
    assert.equal(member.lastScan.at, '2026-12-25T12:00:00.000Z');
    assert.equal(member.lastScan.scanCount, 3);
    assert.equal(member.fees.balanceXrp, 12.5);
    assert.equal(member.fees.feePct, 0);
    assert.equal(member.token, undefined);
    assert.equal(await getTrading(memberConfigKey(MEMBER_ID), null), null);
    const envelope = await loadMemberEnvelope(MEMBER_ID);
    assert.equal(envelope, null);
  });

  it('provisions an isolated member signer and never returns the envelope', async () => {
    const ownerBefore = await ownerSnapshot();
    const ownerKey = await loadPublicKey();
    const res = await membersPost(req('/api/v1/admin/members', {
      method: 'POST',
      headers: adminHeaders(),
      body: JSON.stringify({ memberId: MEMBER_ID, action: 'provision' }),
    }));
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(adminPayloadHasSecrets(body), false);
    assert.equal(body.member.signer.provisioned, true);
    assert.match(body.member.signer.address, /^r/);
    assert.equal(body.member.lastScan.decision, null);
    assert.equal(body.member.lastScan.scanCount, 0);
    assert.equal(body.address, body.member.signer.address);
    const stored = await loadMemberEnvelope(MEMBER_ID);
    assert.equal(stored?.address, body.address);
    assert.ok(stored?.ct);
    assert.equal(JSON.stringify(body).includes(stored!.ct), false);
    const ownerAfter = await ownerSnapshot();
    assert.deepEqual(ownerAfter, ownerBefore);
    const ownerAgain = await loadPublicKey();
    assert.equal(ownerAgain.address, ownerKey.address);
  });

  it('creates a SetRegularKey Xaman payload the trader must approve', async () => {
    const provisioned = await membersPost(req('/api/v1/admin/members', {
      method: 'POST',
      headers: adminHeaders(),
      body: JSON.stringify({ memberId: MEMBER_ID, action: 'provision' }),
    }));
    const signer = (await provisioned.json()).address;
    const uuid = 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee';
    setXamanFetchForTests(async (input, init) => {
      const url = String(input);
      assert.equal(url.endsWith('/payload'), true);
      const payload = JSON.parse(String(init?.body || '{}'));
      assert.equal(payload.txjson.TransactionType, 'SetRegularKey');
      assert.equal(payload.txjson.Account, MEMBER_WALLET);
      assert.equal(payload.txjson.RegularKey, signer);
      return jsonResponse({
        uuid,
        next: { always: 'https://xumm.app/sign/' + uuid },
        refs: { qr_png: 'https://xumm.app/qr/' + uuid + '.png' },
      });
    });

    const res = await membersPost(req('/api/v1/admin/members', {
      method: 'POST',
      headers: adminHeaders(),
      body: JSON.stringify({ memberId: MEMBER_ID, action: 'regular-key' }),
    }));
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.url, 'https://xumm.app/sign/' + uuid);
    assert.equal(body.qr, 'https://xumm.app/qr/' + uuid + '.png');
    assert.equal(body.regularKey, signer);
    assert.equal(adminPayloadHasSecrets(body), false);
  });

  it('marks RegularKey verified only after a live on-ledger match', async () => {
    const provisioned = await membersPost(req('/api/v1/admin/members', {
      method: 'POST',
      headers: adminHeaders(),
      body: JSON.stringify({ memberId: MEMBER_ID, action: 'provision' }),
    }));
    const signer = (await provisioned.json()).address;

    setLedgerFetchForTests(async () => jsonResponse({
      result: { account_data: { Account: MEMBER_WALLET, Balance: '20000000', RegularKey: OTHER_WALLET } },
    }));
    const mismatch = await membersPost(req('/api/v1/admin/members', {
      method: 'POST',
      headers: adminHeaders(),
      body: JSON.stringify({ memberId: MEMBER_ID, action: 'verify' }),
    }));
    assert.equal(mismatch.status, 409);
    const mismatchBody = await mismatch.json();
    assert.equal(mismatchBody.code, 'REGULAR_KEY_MISMATCH');
    assert.equal(mismatchBody.member.regularKeyVerifiedAt, null);

    setLedgerFetchForTests(async () => jsonResponse({
      result: { account_data: { Account: MEMBER_WALLET, Balance: '20000000', RegularKey: signer } },
    }));
    const verified = await membersPost(req('/api/v1/admin/members', {
      method: 'POST',
      headers: adminHeaders(),
      body: JSON.stringify({ memberId: MEMBER_ID, action: 'verify' }),
    }));
    assert.equal(verified.status, 200);
    const verifiedBody = await verified.json();
    assert.equal(verifiedBody.verified, true);
    assert.equal(verifiedBody.regularKey, signer);
    assert.ok(verifiedBody.member.regularKeyVerifiedAt);
  });

  it('enables shadow auto-trade only after verification and never switches to live', async () => {
    const provisioned = await membersPost(req('/api/v1/admin/members', {
      method: 'POST',
      headers: adminHeaders(),
      body: JSON.stringify({ memberId: MEMBER_ID, action: 'provision' }),
    }));
    const signer = (await provisioned.json()).address;

    const blocked = await membersPost(req('/api/v1/admin/members', {
      method: 'POST',
      headers: adminHeaders(),
      body: JSON.stringify({ memberId: MEMBER_ID, action: 'set-enabled', enabled: true }),
    }));
    assert.equal(blocked.status, 409);

    setLedgerFetchForTests(async () => jsonResponse({
      result: { account_data: { Account: MEMBER_WALLET, Balance: '20000000', RegularKey: signer } },
    }));
    const enabled = await membersPost(req('/api/v1/admin/members', {
      method: 'POST',
      headers: adminHeaders(),
      body: JSON.stringify({ memberId: MEMBER_ID, action: 'set-enabled', enabled: true }),
    }));
    assert.equal(enabled.status, 200);
    const enabledBody = await enabled.json();
    assert.equal(enabledBody.member.autoTrade.enabled, true);
    assert.equal(enabledBody.member.autoTrade.mode, 'shadow');

    const live = await membersPost(req('/api/v1/admin/members', {
      method: 'POST',
      headers: adminHeaders(),
      body: JSON.stringify({ memberId: MEMBER_ID, action: 'set-enabled', enabled: true, mode: 'live' }),
    }));
    assert.equal(live.status, 403);
    const liveBody = await live.json();
    assert.equal(liveBody.code, 'LIVE_MODE_TRADER_ONLY');

    const setMode = await membersPost(req('/api/v1/admin/members', {
      method: 'POST',
      headers: adminHeaders(),
      body: JSON.stringify({ memberId: MEMBER_ID, action: 'set-mode', mode: 'live' }),
    }));
    assert.equal(setMode.status, 403);

    await saveMemberAutoConfig(MEMBER_ID, {
      ...defaultMemberAutoConfig(),
      enabled: false,
      mode: 'live',
      regularKey: signer,
      regularKeyVerifiedAt: new Date().toISOString(),
    });
    const liveEnable = await membersPost(req('/api/v1/admin/members', {
      method: 'POST',
      headers: adminHeaders(),
      body: JSON.stringify({ memberId: MEMBER_ID, action: 'set-enabled', enabled: true }),
    }));
    assert.equal(liveEnable.status, 403);
    assert.equal((await liveEnable.json()).code, 'LIVE_MODE_TRADER_ONLY');

    const ownerMode = await getTrading('desk-mode', null);
    assert.equal(ownerMode, 'shadow');
  });
});
