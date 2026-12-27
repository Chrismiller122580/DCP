import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { resetTradingMemoryForTests, setTrading, getTrading } from './tradingStore';
import { generateMemberEnvelope } from './signer/memberKey';
import { saveMemberAutoConfig, defaultMemberAutoConfig, memberPositionsKey, memberStatusKey } from './memberAuto';
import { buildMemberOfferCreate, runMemberShadowScan, type MemberScanDeps, type MemberShadowPosition } from './memberScan';
import { iouSignificantDigitCount } from './xrplIou';
import { LEVEL5 } from './desk/rules';
import type { Market } from './desk/types';

const MEMBER_ID = 'memberid0001';
const MEMBER_WALLET = 'rHb9CJAWyB4rj91VRWn96DkukG4bwdtyTh';
const ISSUER = 'rPT1Sjq2YGrBMTttX4GZHjKu9dyfzbpAYe';
const ENTRY = '2026-12-21T00:00:00.000Z';

function pricedMarket(price: number): Market {
  return {
    X: 1_000_000_000,
    T: 1_000_000_000 / price,
    fee: 0,
    spot: price,
    asks: [{ price, tok: 1e12, xrp: 1e12 * price }],
    bids: [{ price, tok: 1e12, xrp: 1e12 * price }],
  };
}

function openPos(over: Partial<MemberShadowPosition> = {}): MemberShadowPosition {
  return {
    positionId: 'pos-fuzzy-1',
    token: 'FUZZY',
    currency: 'FUZZY',
    issuer: ISSUER,
    qty: 4000,
    qtyIou: '4000',
    costBasisXrp: 40,
    entryPriceXrp: 0.01,
    entryTime: ENTRY,
    peakPriceXrp: 0.01,
    peakExitValueXrp: 40,
    trailingArmed: false,
    partialTpTaken: false,
    shadow: true,
    hash: null,
    ...over,
  };
}

async function seedDesk() {
  await setTrading('public-desk', {
    feePct: 1,
    feeWallet: 'rNBYkS1ZHSekLLoFHGAvbTtgAaXXi9Fm71',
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
      createdAt: new Date().toISOString(),
    }],
  });
}

async function enableShadow() {
  await saveMemberAutoConfig(MEMBER_ID, {
    ...defaultMemberAutoConfig(),
    enabled: true,
    mode: 'shadow',
    regularKey: ISSUER,
    regularKeyVerifiedAt: new Date().toISOString(),
  });
}

async function enableLive(regularKey: string) {
  await saveMemberAutoConfig(MEMBER_ID, {
    ...defaultMemberAutoConfig(),
    enabled: true,
    mode: 'live',
    regularKey,
    regularKeyVerifiedAt: new Date().toISOString(),
  });
}

function wallet(over: Partial<{ regularKey: string | null; lines: { currency: string; account: string; balance: string }[] }> = {}) {
  return async () => ({
    funded: true,
    regularKey: over.regularKey ?? ISSUER,
    balanceXrp: 200,
    ownerCount: 2,
    lines: over.lines ?? [],
  });
}

async function scanAt(opts: {
  price: number;
  now: string;
  vol6h?: number;
  vol24h?: number;
  submitTx?: MemberScanDeps['submitTx'];
  loadWallet?: ReturnType<typeof wallet>;
}) {
  return runMemberShadowScan({
    now: new Date(opts.now),
    scanUniverse: async () => ({ rows: [], notes: [] }),
    loadMarket: async () => pricedMarket(opts.price),
    loadUniverse: async () => [{
      currency: 'FUZZY',
      name: 'FUZZY',
      vol6hxrp: opts.vol6h ?? 2500,
      vol24hxrp: opts.vol24h ?? 8000,
    }],
    loadWallet: opts.loadWallet || wallet(),
    submitTx: opts.submitTx || (async () => {
      throw new Error('shadow scan must not submit');
    }),
  });
}

describe('member Level 5 exits', () => {
  beforeEach(async () => {
    resetTradingMemoryForTests();
    process.env.SIGNER_KEK = 'member-signer-kek-test';
    await seedDesk();
    await enableShadow();
  });

  afterEach(() => {
    delete process.env.MEMBER_FEE_PCT;
  });

  it('shadow-exits a 5.5% stop-loss and never submits', async () => {
    await setTrading(memberPositionsKey(MEMBER_ID), [openPos()]);
    const result = await scanAt({ price: 0.0094, now: '2026-12-21T01:00:00.000Z' });
    assert.equal(result.members[0].submitted, false);
    const positions = await getTrading(memberPositionsKey(MEMBER_ID), []);
    const status = await getTrading(memberStatusKey(MEMBER_ID), null);
    assert.equal(positions.length, 0);
    assert.match(String(status.lastDecision), /shadow-exit:FUZZY:stop_loss/);
  });

  it('takes 50% once at +3.0% net and halves qty and cost basis', async () => {
    await setTrading(memberPositionsKey(MEMBER_ID), [openPos()]);
    await scanAt({ price: 0.01031, now: '2026-12-21T01:00:00.000Z' });
    let positions = await getTrading(memberPositionsKey(MEMBER_ID), []);
    let status = await getTrading(memberStatusKey(MEMBER_ID), null);
    assert.equal(positions.length, 1);
    assert.equal(positions[0].partialTpTaken, true);
    assert.equal(positions[0].qty, 2000);
    assert.equal(positions[0].costBasisXrp, 20);
    assert.match(String(status.lastDecision), /shadow-partial-tp:FUZZY/);

    await scanAt({ price: 0.01031, now: '2026-12-21T01:05:00.000Z' });
    positions = await getTrading(memberPositionsKey(MEMBER_ID), []);
    status = await getTrading(memberStatusKey(MEMBER_ID), null);
    assert.equal(positions.length, 1);
    assert.equal(positions[0].qty, 2000);
    assert.equal(positions[0].partialTpTaken, true);
    assert.equal(String(status.lastDecision).includes('shadow-partial-tp:FUZZY'), false);
  });

  it('arms the trailing stop at +1.25% and exits on a 0.9% trail with a +0.25% floor', async () => {
    await setTrading(memberPositionsKey(MEMBER_ID), [openPos()]);
    await scanAt({ price: 0.0102, now: '2026-12-21T01:00:00.000Z' });
    let positions = await getTrading(memberPositionsKey(MEMBER_ID), []);
    assert.equal(positions.length, 1);
    assert.equal(positions[0].trailingArmed, true);
    assert.ok(positions[0].peakPriceXrp >= 0.0102 - 1e-12);

    await scanAt({ price: 0.01005, now: '2026-12-21T01:05:00.000Z' });
    positions = await getTrading(memberPositionsKey(MEMBER_ID), []);
    const status = await getTrading(memberStatusKey(MEMBER_ID), null);
    assert.equal(positions.length, 0);
    assert.match(String(status.lastDecision), /shadow-exit:FUZZY:trailing_stop/);
    const floor = 0.01 * (1 + LEVEL5.breakevenFloorPct / 100);
    const trail = 0.0102 * (1 - LEVEL5.trailingTrailPct / 100);
    assert.ok(0.01005 <= Math.max(floor, trail) + 1e-12);
  });

  it('exits on 6h momentum when net P&L is <= -1.5% and volume is fading', async () => {
    await setTrading(memberPositionsKey(MEMBER_ID), [openPos()]);
    await scanAt({
      price: 0.00984,
      now: '2026-12-21T06:00:00.000Z',
      vol6h: 1000,
      vol24h: 8000,
    });
    const positions = await getTrading(memberPositionsKey(MEMBER_ID), []);
    const status = await getTrading(memberStatusKey(MEMBER_ID), null);
    assert.equal(positions.length, 0);
    assert.match(String(status.lastDecision), /shadow-exit:FUZZY:momentum_6h_exit/);
  });

  it('time-stops at 12h if flat or red, and holds a winner until 24h', async () => {
    await setTrading(memberPositionsKey(MEMBER_ID), [openPos()]);
    await scanAt({ price: 0.0099, now: '2026-12-21T12:00:00.000Z' });
    let positions = await getTrading(memberPositionsKey(MEMBER_ID), []);
    let status = await getTrading(memberStatusKey(MEMBER_ID), null);
    assert.equal(positions.length, 0);
    assert.match(String(status.lastDecision), /shadow-exit:FUZZY:smart_time_stop/);

    await setTrading(memberPositionsKey(MEMBER_ID), [openPos({ positionId: 'pos-fuzzy-2', partialTpTaken: true })]);
    await scanAt({ price: 0.0102, now: '2026-12-21T13:00:00.000Z' });
    positions = await getTrading(memberPositionsKey(MEMBER_ID), []);
    status = await getTrading(memberStatusKey(MEMBER_ID), null);
    assert.equal(positions.length, 1);
    assert.equal(String(status.lastDecision).includes('smart_time_stop'), false);

    await scanAt({ price: 0.0102, now: '2026-12-22T00:00:00.000Z' });
    positions = await getTrading(memberPositionsKey(MEMBER_ID), []);
    status = await getTrading(memberStatusKey(MEMBER_ID), null);
    assert.equal(positions.length, 0);
    assert.match(String(status.lastDecision), /shadow-exit:FUZZY:smart_time_stop_24h_cap/);
  });

  it('takes the final +5.0% net profit', async () => {
    await setTrading(memberPositionsKey(MEMBER_ID), [openPos({ partialTpTaken: true })]);
    await scanAt({ price: 0.01051, now: '2026-12-21T02:00:00.000Z' });
    const positions = await getTrading(memberPositionsKey(MEMBER_ID), []);
    const status = await getTrading(memberStatusKey(MEMBER_ID), null);
    assert.equal(positions.length, 0);
    assert.match(String(status.lastDecision), /shadow-exit:FUZZY:take_profit/);
  });

  it('starts a re-entered token with a fresh peak and does not inherit a stale trail', async () => {
    await setTrading('desk-shadow-state', {
      peaks: { FUZZY: { peakPriceXrp: 0.03, peakExitValueXrp: 120 } },
    });
    await setTrading(memberPositionsKey(MEMBER_ID), [openPos({
      entryPriceXrp: 0.02,
      costBasisXrp: 40,
      qty: 2000,
      qtyIou: '2000',
      peakPriceXrp: 0.022,
      peakExitValueXrp: 44,
      trailingArmed: true,
    })]);
    await scanAt({ price: 0.0188, now: '2026-12-21T01:00:00.000Z' });
    assert.equal((await getTrading(memberPositionsKey(MEMBER_ID), [])).length, 0);

    await setTrading(memberPositionsKey(MEMBER_ID), [openPos({
      positionId: 'pos-fuzzy-reentry',
      entryPriceXrp: 0.01,
      peakPriceXrp: 0.01,
      peakExitValueXrp: 40,
      trailingArmed: false,
    })]);
    await scanAt({ price: 0.0101, now: '2026-12-21T02:00:00.000Z' });
    const positions = await getTrading(memberPositionsKey(MEMBER_ID), []);
    const status = await getTrading(memberStatusKey(MEMBER_ID), null);
    assert.equal(positions.length, 1);
    assert.equal(positions[0].positionId, 'pos-fuzzy-reentry');
    assert.ok(positions[0].peakPriceXrp < 0.02);
    assert.equal(String(status.lastDecision).includes('trailing_stop'), false);
    const ownerPeaks = await getTrading('desk-shadow-state', null);
    assert.equal(ownerPeaks.peaks.FUZZY.peakPriceXrp, 0.03);
  });
});

describe('member live exits', () => {
  beforeEach(async () => {
    resetTradingMemoryForTests();
    process.env.SIGNER_KEK = 'member-signer-kek-test';
    await seedDesk();
  });

  it('submits a live sell with Flags 655360 and 16-digit IOU rounding', async () => {
    const signer = await generateMemberEnvelope(MEMBER_ID);
    await enableLive(signer.address);
    await setTrading(memberPositionsKey(MEMBER_ID), [openPos({ shadow: false, qty: 1 / 3, qtyIou: '0.3333333333333333', costBasisXrp: 40, entryPriceXrp: 120 })]);

    const seen: { flags?: number; tokens?: string }[] = [];
    await scanAt({
      price: 112.8,
      now: '2026-12-21T01:00:00.000Z',
      loadWallet: wallet({
        regularKey: signer.address,
        lines: [{ currency: 'FUZZY', account: ISSUER, balance: '0.3333333333333333' }],
      }),
      submitTx: async ({ tx }: { tx: Record<string, unknown> }) => {
        const tokens = tx.TakerGets as { value: string };
        seen.push({ flags: tx.Flags as number | undefined, tokens: tokens.value });
        return { ok: true, shadow: false, submitted: true, hash: 'SELLHASH', tx };
      },
    });

    assert.equal(seen.length, 1);
    assert.equal(seen[0].flags, 655360);
    assert.equal(iouSignificantDigitCount(seen[0].tokens || '') <= 16, true);
    const built = buildMemberOfferCreate({
      wallet: MEMBER_WALLET,
      side: 'sell',
      currency: 'FUZZY',
      issuer: ISSUER,
      xrp: 20,
      tokens: 1 / 3,
    });
    assert.equal(built.Flags, 655360);
    assert.equal((await getTrading(memberPositionsKey(MEMBER_ID), [])).length, 0);
    const status = await getTrading(memberStatusKey(MEMBER_ID), null);
    assert.match(String(status.lastDecision), /live-exit:FUZZY:stop_loss/);
  });

  it('blocks a live exit when RegularKey is not verified on ledger', async () => {
    const signer = await generateMemberEnvelope(MEMBER_ID);
    await enableLive(signer.address);
    await setTrading(memberPositionsKey(MEMBER_ID), [openPos({ shadow: false })]);
    let submitted = 0;
    await scanAt({
      price: 0.0094,
      now: '2026-12-21T01:00:00.000Z',
      loadWallet: wallet({
        regularKey: ISSUER,
        lines: [{ currency: 'FUZZY', account: ISSUER, balance: '4000' }],
      }),
      submitTx: async () => {
        submitted += 1;
        throw new Error('live exit must stay blocked');
      },
    });
    assert.equal(submitted, 0);
    const positions = await getTrading(memberPositionsKey(MEMBER_ID), []);
    const status = await getTrading(memberStatusKey(MEMBER_ID), null);
    assert.equal(positions.length, 1);
    assert.equal(status.lastDecision, 'live-blocked:regular-key');
  });

  it('caps a live sell at the on-ledger trust line balance', async () => {
    const signer = await generateMemberEnvelope(MEMBER_ID);
    await enableLive(signer.address);
    await setTrading(memberPositionsKey(MEMBER_ID), [openPos({ shadow: false, qty: 4000 })]);
    let sold = '';
    await scanAt({
      price: 0.0094,
      now: '2026-12-21T01:00:00.000Z',
      loadWallet: wallet({
        regularKey: signer.address,
        lines: [{ currency: 'FUZZY', account: ISSUER, balance: '1500' }],
      }),
      submitTx: async ({ tx }: { tx: Record<string, unknown> }) => {
        sold = String((tx.TakerGets as { value: string }).value);
        return { ok: true, shadow: false, submitted: true, hash: 'CAP', tx };
      },
    });
    assert.equal(Number(sold) <= 1500, true);
    assert.equal(Number(sold) > 0, true);
  });
});
