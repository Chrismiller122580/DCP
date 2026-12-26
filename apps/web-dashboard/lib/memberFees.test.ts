import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { resetTradingMemoryForTests, setTrading } from './tradingStore';
import {
  DEFAULT_MEMBER_FEE_PCT,
  configuredMemberFeePct,
  resolveMemberFeePct,
} from './memberFeeRate';
import {
  buildMemberFeeTopupTx,
  loadMemberFeeLedger,
  memberFeeTopupDestination,
  quoteMemberTradeFee,
  setMemberFeePctOverride,
} from './memberFees';
import { defaultMemberAutoConfig, normalizeMemberAutoConfig } from './memberAuto';
import { createMemberFeeTopupPayload } from './memberAutoActions';
import type { Member } from './publicDesk';

const MEMBER_ID = 'memberid0001';
const MEMBER_WALLET = 'rHb9CJAWyB4rj91VRWn96DkukG4bwdtyTh';
const FEE_WALLET = 'rNBYkS1ZHSekLLoFHGAvbTtgAaXXi9Fm71';

const MEMBER: Member = {
  id: MEMBER_ID,
  name: 'Trader',
  email: 'trader@example.com',
  wallet: MEMBER_WALLET,
  code: 'TRADE1',
  referredBy: null,
  token: 'existing-member-token-value-0001',
  createdAt: new Date().toISOString(),
};

describe('configurable member fee rate', () => {
  beforeEach(() => {
    resetTradingMemoryForTests();
    delete process.env.MEMBER_FEE_PCT;
  });

  afterEach(() => {
    delete process.env.MEMBER_FEE_PCT;
  });

  it('defaults to 0% when MEMBER_FEE_PCT is unset or invalid', async () => {
    assert.equal(DEFAULT_MEMBER_FEE_PCT, 0);
    assert.equal(configuredMemberFeePct(undefined), 0);
    assert.equal(configuredMemberFeePct(''), 0);
    assert.equal(configuredMemberFeePct('nope'), 0);
    process.env.MEMBER_FEE_PCT = 'abc';
    assert.equal(configuredMemberFeePct(), 0);
    const ledger = await loadMemberFeeLedger(MEMBER_ID);
    assert.equal(ledger.feePct, 0);
    assert.equal(quoteMemberTradeFee(100, ledger.feePct), 0);
    assert.equal(defaultMemberAutoConfig().feePct, 0);
  });

  it('respects a valid MEMBER_FEE_PCT and clamps negatives or values over 5%', () => {
    process.env.MEMBER_FEE_PCT = '0.25';
    assert.equal(configuredMemberFeePct(), 0.25);
    assert.equal(quoteMemberTradeFee(100, configuredMemberFeePct()), 0.25);
    assert.equal(configuredMemberFeePct('-1'), 0);
    assert.equal(configuredMemberFeePct('9'), 5);
    assert.equal(resolveMemberFeePct(0.25), 0.25);
    assert.equal(normalizeMemberAutoConfig({ feePct: 0.25 }).feePct, 0.25);
  });

  it('lets a stored per-member override win over the env default', async () => {
    process.env.MEMBER_FEE_PCT = '0.25';
    await setMemberFeePctOverride(MEMBER_ID, 0.4);
    const ledger = await loadMemberFeeLedger(MEMBER_ID);
    assert.equal(ledger.feePct, 0.4);
    assert.equal(quoteMemberTradeFee(50, ledger.feePct), 0.2);
  });
});

describe('prepaid fee wallet destination', () => {
  beforeEach(() => {
    resetTradingMemoryForTests();
  });

  it('uses a valid desk.feeWallet for Xaman top-ups', async () => {
    await setTrading('public-desk', {
      feePct: 1,
      feeWallet: FEE_WALLET,
      adminCode: 'ADMIN1',
      xamanKey: 'xaman-key',
      xamanSecret: 'xaman-secret',
      members: [MEMBER],
    });
    assert.equal(await memberFeeTopupDestination(), FEE_WALLET);
    const tx = buildMemberFeeTopupTx({ wallet: MEMBER_WALLET, feeWallet: FEE_WALLET, xrp: 12 });
    assert.equal(tx.TransactionType, 'Payment');
    assert.equal(tx.Destination, FEE_WALLET);
    assert.equal(tx.Account, MEMBER_WALLET);
  });

  it('returns a clear error when desk.feeWallet is missing or invalid', async () => {
    await setTrading('public-desk', {
      feePct: 1,
      feeWallet: 'not-a-wallet',
      adminCode: 'ADMIN1',
      xamanKey: 'xaman-key',
      xamanSecret: 'xaman-secret',
      members: [MEMBER],
    });
    await assert.rejects(() => memberFeeTopupDestination(), /Prepaid fee wallet is not configured/);
    assert.throws(
      () => buildMemberFeeTopupTx({ wallet: MEMBER_WALLET, feeWallet: 'bad', xrp: 12 }),
      /Prepaid fee wallet is not configured/,
    );
    const payload = await createMemberFeeTopupPayload(MEMBER, 12);
    assert.equal(payload.ok, false);
    if (!payload.ok) {
      assert.equal(payload.code, 'FEE_WALLET_UNCONFIGURED');
      assert.match(payload.error, /Prepaid fee wallet is not configured/);
    }
  });
});
