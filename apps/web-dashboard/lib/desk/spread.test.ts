import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { spreadOk } from './filters';
import { ammAsk, ammBid, executableBidAsk, spreadPct } from './market';
import { savedMaxSpreadPct, spreadFailMessage, spreadOverCap } from '../trading/spreadCap';
import { scanFails } from '../trading/moreXrp';
import type { Market } from './types';

function market(over: Partial<Market> = {}): Market {
  return {
    X: 100_000,
    T: 10_000_000,
    fee: 0.01,
    spot: 0.01,
    asks: [{ price: 0.01005, tok: 1_000_000, xrp: 10_050 }],
    bids: [{ price: 0.00995, tok: 1_000_000, xrp: 9_950 }],
    ...over,
  };
}

describe('saved maxSpreadPct enforcement', () => {
  it('uses the saved 2.0% cap instead of a hardcoded 2.5%', () => {
    assert.equal(savedMaxSpreadPct({ maxSpreadPct: 2 }), 2);
    assert.equal(savedMaxSpreadPct({ maxSpreadPct: 2.0 }), 2);
    assert.equal(savedMaxSpreadPct({}), 2);
    assert.equal(savedMaxSpreadPct(null), 2);
    assert.equal(savedMaxSpreadPct({ maxSpreadPct: 'nope' }), 2);
  });

  it('rejects 2.1% and accepts 1.9% when the saved cap is 2.0%', () => {
    const cap = savedMaxSpreadPct({ maxSpreadPct: 2 });
    assert.equal(cap, 2);
    assert.equal(spreadOverCap(1.9, cap), false);
    assert.equal(spreadOk(1.9, cap), true);
    assert.equal(spreadOverCap(2.0, cap), false);
    assert.equal(spreadOk(2.0, cap), true);
    assert.equal(spreadOverCap(2.1, cap), true);
    assert.equal(spreadOk(2.1, cap), false);
    assert.equal(spreadFailMessage(2.1, cap), 'spread 2.1% over 2%');
  });

  it('does not treat a stale 2.5% panel default as the saved preference', () => {
    const saved = savedMaxSpreadPct({ maxSpreadPct: 2 });
    const stalePanelDefault = 2.5;
    assert.notEqual(saved, stalePanelDefault);
    assert.equal(spreadOverCap(2.1, saved), true);
    assert.equal(spreadOverCap(2.1, stalePanelDefault), false);
  });
});

describe('executable AMM + CLOB spread', () => {
  it('matches the desk mid-price formula on a CLOB that sits inside the AMM', () => {
    const m = market({
      asks: [{ price: 0.01005, tok: 1000, xrp: 10.05 }],
      bids: [{ price: 0.00995, tok: 1000, xrp: 9.95 }],
    });
    const clob = ((0.01005 - 0.00995) / ((0.01005 + 0.00995) / 2)) * 100;
    assert.ok(Math.abs((spreadPct(m) || 0) - clob) < 1e-9);
  });

  it('uses the AMM when the CLOB is wider than the fee-inclusive pool', () => {
    const m = market({
      fee: 0.01,
      spot: 0.01,
      asks: [{ price: 0.0104, tok: 1000, xrp: 10.4 }],
      bids: [{ price: 0.0096, tok: 1000, xrp: 9.6 }],
    });
    const book = executableBidAsk(m);
    assert.ok(book);
    assert.equal(book?.ask, ammAsk(m));
    assert.equal(book?.bid, ammBid(m));
    const ammSpread = spreadPct(m);
    const clobSpread = ((0.0104 - 0.0096) / 0.01) * 100;
    assert.ok(ammSpread != null && ammSpread < clobSpread);
    assert.ok(Math.abs((ammSpread || 0) - 2.009999) < 0.001);
  });

  it('prices AMM-only thin books from pool fee, and CLOB-only books from offers', () => {
    const ammOnly = market({ asks: [], bids: [] });
    assert.ok(Math.abs((spreadPct(ammOnly) || 0) - 2.009999) < 0.001);

    const clobOnly = market({
      X: 0,
      T: 1,
      fee: 0,
      spot: 0,
      asks: [{ price: 1.02, tok: 10, xrp: 10.2 }],
      bids: [{ price: 1.00, tok: 10, xrp: 10 }],
    });
    const expected = ((1.02 - 1.0) / 1.01) * 100;
    assert.ok(Math.abs((spreadPct(clobOnly) || 0) - expected) < 1e-9);
  });

  it('returns null when neither AMM nor CLOB can quote both sides', () => {
    assert.equal(spreadPct(market({ X: 0, T: 1, spot: 0, asks: [], bids: [] })), null);
    assert.equal(spreadPct(market({ X: 0, T: 1, spot: 0, asks: [{ price: 1, tok: 1, xrp: 1 }], bids: [] })), null);
  });

  it('reproduces the 23 Dec 2026 SEAL live book at 1.922%, not the stale 5.034% CLOB', () => {
    const live: Market = {
      X: 47147.419183,
      T: 34973293014.10422,
      fee: 0.01,
      spot: 1.348097794622489e-6,
      asks: [{ price: 1.3611167844643645e-6, tok: 266361.420370459, xrp: 0.362549 }],
      bids: [{ price: 1.335199160680514e-6, tok: 2246855.81622968, xrp: 3 }],
    };
    const liveSpread = spreadPct(live);
    assert.ok(liveSpread != null);
    assert.ok(Math.abs(liveSpread - 1.922447) < 0.001);
    assert.equal(spreadOverCap(liveSpread, 2), false);

    const staleClob: Market = {
      ...live,
      asks: [{ price: 1.4e-6, tok: 10_000_000, xrp: 14 }],
      bids: [{ price: 1.331251053294888e-6, tok: 2_246_855, xrp: 3 }],
    };
    const staleClobOnly = ((1.4e-6 - 1.331251053294888e-6) / ((1.4e-6 + 1.331251053294888e-6) / 2)) * 100;
    assert.ok(Math.abs(staleClobOnly - 5.034) < 0.001);
    const staleExecutable = spreadPct(staleClob);
    assert.ok(staleExecutable != null && staleExecutable < 2.1);
    assert.ok(staleExecutable != null && Math.abs(staleExecutable - 5.034) > 1);
  });
});

describe('execute scanFails spread source', () => {
  it('ignores a cached scan spread so the live book can decide', () => {
    const fails = scanFails(
      { reason: 'passes: +4.0% 24h, vol pace 1.20x', spreadPct: 5.034, move24h: 4, volumePace: 1.2 },
      { min24hMove: 3, minVolumePace: 1, maxSpreadPct: 2 },
      { ignoreSpread: true },
    );
    assert.equal(fails.some((row) => row.startsWith('spread ')), false);
  });
});
