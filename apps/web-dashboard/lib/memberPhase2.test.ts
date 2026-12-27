import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { resetTradingMemoryForTests, setTrading, getTrading } from './tradingStore';
import { generateEnvelope, loadPublicKey } from './signer/key';
import { generateMemberEnvelope } from './signer/memberKey';
import { validateMemberSignedTx } from './signer/memberRules';
import { setLedgerFetchForTests } from './ledgerAccount';
import { saveMemberAutoConfig, defaultMemberAutoConfig, OWNER_TRADING_KEYS, memberPositionsKey, memberStatusKey } from './memberAuto';
import { buildMemberOfferCreate, runMemberShadowScan } from './memberScan';
import { submitMemberTx, setMemberSubmitForTests } from './signer/memberSign';
import {
  buildMemberFeeTopupTx,
  creditMemberFeeTopup,
  debitMemberTradeFee,
  loadMemberFeeLedger,
  quoteMemberTradeFee,
  rememberMemberFeeTopup,
} from './memberFees';
import { iouSignificantDigitCount } from './xrplIou';
import type { ScanRow } from './desk/types';
import { shouldShowTraderTutorial } from './traderTutorial';

const MEMBER_ID = 'memberid0001';
const MEMBER_WALLET = 'rHb9CJAWyB4rj91VRWn96DkukG4bwdtyTh';
const OTHER_WALLET = 'rPT1Sjq2YGrBMTttX4GZHjKu9dyfzbpAYe';
const OWNER_WALLET = 'rNBYkS1ZHSekLLoFHGAvbTtgAaXXi9Fm71';

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
}

function passingRow(): ScanRow {
  return {
    token: 'FUZZY',
    currency: 'FUZZY',
    issuer: OTHER_WALLET,
    reason: 'passes',
    passed: true,
    inUniverse: true,
    needsTrustset: false,
    move24hPct: 6,
    poolXrp: 40000,
    vol24hXrp: 8000,
    volPaceRatio: 1.2,
    spreadPct: 1,
    impactPct: 0.4,
    netTpPct: 5,
    costPct: 1,
    coverageX: 3,
    netTpXrp: 1,
    sizeXrp: 40,
    plannedSizeXrp: 40,
    fittedXrp: 40,
    fourHourUp: true,
  };
}

async function seedOwnerDesk() {
  await setTrading('positions', [{ token: 'OWNERPOS' }]);
  await setTrading('status', { owner: true, mode: 'shadow' });
  await setTrading('buy-limits', { maxHoldings: 4 });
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
      createdAt: new Date().toISOString(),
    }],
  });
}

async function ownerSnapshot() {
  const snap: Record<string, unknown> = {};
  for (const key of OWNER_TRADING_KEYS) snap[key] = await getTrading(key, null);
  snap.key_envelope = await getTrading('key_envelope', null);
  return snap;
}

describe('member shadow scanner isolation', () => {
  beforeEach(async () => {
    resetTradingMemoryForTests();
    process.env.SIGNER_KEK = 'member-signer-kek-test';
    await seedOwnerDesk();
    await generateEnvelope();
  });

  afterEach(() => {
    setLedgerFetchForTests(null);
    setMemberSubmitForTests(null);
  });

  it('writes only member positions and status for opted-in members', async () => {
    await saveMemberAutoConfig(MEMBER_ID, {
      ...defaultMemberAutoConfig(),
      enabled: true,
      mode: 'shadow',
      regularKey: OTHER_WALLET,
      regularKeyVerifiedAt: new Date().toISOString(),
    });
    const before = await ownerSnapshot();
    const ownerKey = await loadPublicKey();

    const result = await runMemberShadowScan({
      scanUniverse: async () => ({ rows: [passingRow()], notes: [] }),
      loadMarket: async () => ({
        X: 100_000,
        T: 10_000_000,
        fee: 0.003,
        spot: 0.01,
        asks: [{ price: 0.01005, tok: 1_000_000, xrp: 10_050 }],
        bids: [{ price: 0.00995, tok: 1_000_000, xrp: 9_950 }],
      }),
      loadWallet: async () => ({
        funded: true,
        regularKey: OTHER_WALLET,
        balanceXrp: 200,
        ownerCount: 2,
        lines: [],
      }),
      submitTx: async () => {
        throw new Error('shadow scan must not submit');
      },
    });

    assert.equal(result.members[0].skipped, false);
    assert.equal(result.members[0].submitted, false);
    assert.equal(result.members[0].plannedEntry, 'FUZZY');

    const positions = await getTrading(memberPositionsKey(MEMBER_ID), []);
    const status = await getTrading(memberStatusKey(MEMBER_ID), null);
    assert.equal(positions.length, 1);
    assert.equal(positions[0].token, 'FUZZY');
    assert.equal(positions[0].shadow, true);
    assert.equal(iouSignificantDigitCount(positions[0].qtyIou) <= 16, true);
    assert.match(String(status.lastDecision), /shadow-entry:FUZZY/);

    const after = await ownerSnapshot();
    assert.deepEqual(after, before);
    assert.equal((await loadPublicKey()).address, ownerKey.address);
    assert.equal((await getTrading('positions', []))[0].token, 'OWNERPOS');
    assert.equal(typeof positions[0].peakPriceXrp, 'number');
    assert.equal((await getTrading('desk-shadow-state', null)).peaks, undefined);
  });

  it('does not inherit owner desk peaks or keep a member peaks map', async () => {
    await setTrading('desk-shadow-state', {
      peaks: { XAH: { peakPriceXrp: 0.040225, peakExitValueXrp: 450.14 } },
      closed: [],
    });
    await saveMemberAutoConfig(MEMBER_ID, {
      ...defaultMemberAutoConfig(),
      enabled: true,
      mode: 'shadow',
      regularKey: OTHER_WALLET,
      regularKeyVerifiedAt: new Date().toISOString(),
    });
    await setTrading(memberPositionsKey(MEMBER_ID), [{
      token: 'XAH',
      currency: 'XAH',
      issuer: OTHER_WALLET,
      qty: 11013,
      qtyIou: '11013',
      costBasisXrp: 250,
      entryPriceXrp: 0.0227,
      entryTime: '2026-12-24T16:00:00.000Z',
      shadow: true,
      hash: null,
    }]);

    const before = await ownerSnapshot();
    await runMemberShadowScan({
      scanUniverse: async () => ({ rows: [], notes: [] }),
      loadMarket: async () => {
        throw new Error('member scanner should not quote owner peaks');
      },
      loadWallet: async () => ({
        funded: true,
        regularKey: OTHER_WALLET,
        balanceXrp: 200,
        ownerCount: 2,
        lines: [],
      }),
      submitTx: async () => {
        throw new Error('shadow scan must not submit');
      },
    });

    const memberPositions = await getTrading(memberPositionsKey(MEMBER_ID), []);
    assert.equal(memberPositions.length, 1);
    assert.equal(memberPositions[0].token, 'XAH');
    assert.equal(memberPositions[0].peakPriceXrp, 0.0227);
    assert.notEqual(memberPositions[0].peakPriceXrp, 0.040225);
    assert.equal(memberPositions[0].entryPriceXrp, 0.0227);
    const ownerState = await getTrading('desk-shadow-state', null);
    assert.equal(ownerState.peaks.XAH.peakPriceXrp, 0.040225);
    assert.deepEqual(await ownerSnapshot(), before);
  });

  it('skips members who have not opted in and never touches owner keys', async () => {
    await saveMemberAutoConfig(MEMBER_ID, defaultMemberAutoConfig());
    const before = await ownerSnapshot();
    const result = await runMemberShadowScan({
      scanUniverse: async () => {
        throw new Error('disabled members must not be scanned');
      },
    });
    assert.equal(result.members[0].skipped, true);
    assert.equal(result.members[0].reason, 'disabled');
    assert.deepEqual(await ownerSnapshot(), before);
  });
});

describe('RegularKey gating for live member submits', () => {
  beforeEach(async () => {
    resetTradingMemoryForTests();
    process.env.SIGNER_KEK = 'member-signer-kek-test';
    await seedOwnerDesk();
  });

  afterEach(() => {
    setLedgerFetchForTests(null);
    setMemberSubmitForTests(null);
  });

  it('refuses live submits until enabled, live, and on-ledger RegularKey match', async () => {
    const signer = await generateMemberEnvelope(MEMBER_ID);
    await saveMemberAutoConfig(MEMBER_ID, {
      ...defaultMemberAutoConfig(),
      enabled: true,
      mode: 'shadow',
      regularKey: signer.address,
      regularKeyVerifiedAt: new Date().toISOString(),
    });

    let submitted = 0;
    setMemberSubmitForTests(async () => {
      submitted += 1;
      return { hash: 'ABC', result: 'tesSUCCESS' };
    });
    setLedgerFetchForTests(async () => jsonResponse({
      result: { account_data: { Account: MEMBER_WALLET, Balance: '200000000', RegularKey: signer.address } },
    }));

    const tx = buildMemberOfferCreate({
      wallet: MEMBER_WALLET,
      side: 'buy',
      currency: 'FUZZY',
      issuer: OTHER_WALLET,
      xrp: 25,
      tokens: 1 / 3,
    });
    const shadow = await submitMemberTx({ memberId: MEMBER_ID, wallet: MEMBER_WALLET, tx });
    assert.equal(shadow.ok, true);
    if (shadow.ok) {
      assert.equal(shadow.submitted, false);
      assert.equal(shadow.shadow, true);
    }
    assert.equal(submitted, 0);

    await saveMemberAutoConfig(MEMBER_ID, {
      ...defaultMemberAutoConfig(),
      enabled: true,
      mode: 'live',
      regularKey: signer.address,
      regularKeyVerifiedAt: new Date().toISOString(),
    });
    setLedgerFetchForTests(async () => jsonResponse({
      result: { account_data: { Account: MEMBER_WALLET, Balance: '200000000', RegularKey: OTHER_WALLET } },
    }));
    const mismatched = await submitMemberTx({ memberId: MEMBER_ID, wallet: MEMBER_WALLET, tx });
    assert.equal(mismatched.ok, true);
    if (mismatched.ok) assert.equal(mismatched.submitted, false);
    assert.equal(submitted, 0);

    setLedgerFetchForTests(async () => jsonResponse({
      result: { account_data: { Account: MEMBER_WALLET, Balance: '200000000', RegularKey: signer.address } },
    }));
    const live = await submitMemberTx({ memberId: MEMBER_ID, wallet: MEMBER_WALLET, tx });
    assert.equal(live.ok, true);
    if (live.ok) {
      assert.equal(live.submitted, true);
      const pays = live.tx.TakerPays as { value: string };
      assert.equal(iouSignificantDigitCount(pays.value) <= 16, true);
    }
    assert.equal(submitted, 1);
  });

  it('never lets the automated signer submit Payment, SetRegularKey, or AccountSet', async () => {
    const signer = await generateMemberEnvelope(MEMBER_ID);
    await saveMemberAutoConfig(MEMBER_ID, {
      ...defaultMemberAutoConfig(),
      enabled: true,
      mode: 'live',
      regularKey: signer.address,
      regularKeyVerifiedAt: new Date().toISOString(),
    });
    setLedgerFetchForTests(async () => jsonResponse({
      result: { account_data: { Account: MEMBER_WALLET, Balance: '200000000', RegularKey: signer.address } },
    }));
    for (const TransactionType of ['Payment', 'SetRegularKey', 'AccountSet']) {
      const result = await submitMemberTx({
        memberId: MEMBER_ID,
        wallet: MEMBER_WALLET,
        tx: { TransactionType, Account: MEMBER_WALLET },
      });
      assert.equal(result.ok, false);
      if (!result.ok) assert.equal(result.code, 'TX_TYPE_FORBIDDEN');
    }
    const mismatch = validateMemberSignedTx({
      TransactionType: 'OfferCreate',
      Account: OTHER_WALLET,
      TakerGets: '25000000',
      TakerPays: { currency: 'FUZZY', issuer: OTHER_WALLET, value: '100' },
    }, { wallet: MEMBER_WALLET, minTradeXrp: 25, maxTradeXrp: 400 });
    assert.equal(mismatch.ok, false);
  });
});

describe('prepaid member fee accounting', () => {
  beforeEach(async () => {
    resetTradingMemoryForTests();
    await seedOwnerDesk();
  });

  it('defaults to a 0% fee and does not debit prepaid credit', async () => {
    const ledger = await loadMemberFeeLedger(MEMBER_ID);
    assert.equal(ledger.feePct, 0);
    assert.equal(ledger.balanceXrp, 0);
    assert.equal(quoteMemberTradeFee(100, ledger.feePct), 0);
    const debit = await debitMemberTradeFee(MEMBER_ID, 100);
    assert.equal(debit.ok, true);
    if (debit.ok) assert.equal(debit.feeXrp, 0);
    const after = await loadMemberFeeLedger(MEMBER_ID);
    assert.equal(after.balanceXrp, 0);
  });

  it('builds a user-approved Xaman Payment top-up and credits only after the member wallet signs', async () => {
    const tx = buildMemberFeeTopupTx({ wallet: MEMBER_WALLET, feeWallet: OWNER_WALLET, xrp: 12 });
    assert.equal(tx.TransactionType, 'Payment');
    assert.equal(tx.Account, MEMBER_WALLET);
    assert.equal(tx.Destination, OWNER_WALLET);
    assert.equal(tx.Amount, '12000000');

    await rememberMemberFeeTopup(MEMBER_ID, 'topup-uuid-1', 12);
    const rejected = await creditMemberFeeTopup({
      memberId: MEMBER_ID,
      wallet: MEMBER_WALLET,
      signedAccount: OTHER_WALLET,
      uuid: 'topup-uuid-1',
    });
    assert.equal(rejected.ok, false);

    const credited = await creditMemberFeeTopup({
      memberId: MEMBER_ID,
      wallet: MEMBER_WALLET,
      signedAccount: MEMBER_WALLET,
      uuid: 'topup-uuid-1',
      txHash: 'FEED',
    });
    assert.equal(credited.ok, true);
    if (credited.ok) assert.equal(credited.ledger.balanceXrp, 12);

    const owner = await getTrading('key_envelope', null);
    assert.equal(owner, null);
    const fees = await getTrading(`member:${MEMBER_ID}:fees`, null);
    assert.equal(fees.balanceXrp, 12);
  });
});

describe('returning trader trade page gating', () => {
  it('keeps the pre-login walkthrough hidden for signed-out /trade visitors', () => {
    assert.equal(shouldShowTraderTutorial({ signedIn: false, dismissed: false }), false);
  });
});
