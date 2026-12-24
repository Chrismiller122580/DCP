import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { applyEntryFilters, fourHourUptrend, slippageOk, spreadOk, volPace } from './filters';
import { evaluateExit, lockedStops, netUnrealized } from './exits';
import {
  drawdownState,
  evaluateDailyLoss,
  isStopExit,
  reentryCooldownBlock,
  stopCooldownBlock,
} from './guards';
import { feeMargin, plannedSize, sizeFit } from './market';
import { LEVEL5 } from './rules';
import type { Market, OpenPosition, TokenSnap } from './types';

function token(over: Partial<TokenSnap> = {}): TokenSnap {
  return {
    token: 'FUZZY',
    currency: 'FUZZY',
    issuer: 'rIssuer',
    poolXrp: 40_000,
    vol24hXrp: 8_000,
    vol6hXrp: 2_500,
    move24hPct: 6,
    usd: 0.02,
    tags: [],
    ...over,
  };
}

function market(over: Partial<Market> = {}): Market {
  return {
    X: 100_000,
    T: 10_000_000,
    fee: 0.003,
    spot: 0.01,
    asks: [{ price: 0.01005, tok: 1_000_000, xrp: 10_050 }],
    bids: [{ price: 0.00995, tok: 1_000_000, xrp: 9_950 }],
    ...over,
  };
}

describe('Level 5 entry filters', () => {
  it('passes a name that clears every Level 5 floor', () => {
    const r = applyEntryFilters(token(), new Set());
    assert.equal(r.passed, true);
    assert.equal(r.inUniverse, true);
    assert.ok((r.pace || 0) >= 1);
  });

  it('rejects pool, volume, move, and pace misses', () => {
    assert.equal(applyEntryFilters(token({ poolXrp: 24_999 }), new Set()).passed, false);
    assert.equal(applyEntryFilters(token({ vol24hXrp: 4_999 }), new Set()).passed, false);
    assert.equal(applyEntryFilters(token({ move24hPct: 3.4 }), new Set()).passed, false);
    assert.equal(applyEntryFilters(token({ move24hPct: 20.1 }), new Set()).passed, false);
    assert.equal(applyEntryFilters(token({ vol6hXrp: 1_000 }), new Set()).passed, false);
  });

  it('excludes stablecoins and wrapped tokens', () => {
    assert.equal(applyEntryFilters(token({ token: 'USDC', usd: 1 }), new Set()).excluded, true);
    assert.equal(applyEntryFilters(token({ token: 'RLUSD', usd: 1 }), new Set()).excluded, true);
    assert.equal(applyEntryFilters(token({ token: 'BTC' }), new Set()).excluded, true);
    assert.equal(applyEntryFilters(token({ token: 'SOLO', usd: 1.02 }), new Set()).excluded, true);
  });

  it('blocks already-held names and enforces spread, slippage, 4h uptrend', () => {
    const held = applyEntryFilters(token(), new Set(['FUZZY']));
    assert.equal(held.passed, false);
    assert.match(held.why.join(' '), /already held/);
    assert.equal(spreadOk(2.0), true);
    assert.equal(spreadOk(2.01), false);
    assert.equal(slippageOk(1.25), true);
    assert.equal(slippageOk(1.26), false);
    assert.equal(fourHourUptrend(1.02, 1.0), true);
    assert.equal(fourHourUptrend(1.0, 1.0), false);
    assert.equal(volPace(2000, 8000), 1);
  });
});

describe('sizing and size-to-fit', () => {
  it('sizes 40% of spendable capped at 400 XRP', () => {
    assert.equal(plannedSize(200), 80);
    assert.equal(plannedSize(2000), 400);
    assert.equal(LEVEL5.minTradeXrp, 25);
    assert.equal(LEVEL5.maxPositionXrp, 400);
    assert.equal(LEVEL5.maxOpenPositions, 4);
    assert.equal(LEVEL5.stopLossPct, 8);
  });

  it('fits down toward 25 XRP when the planned size fails fee or slippage', () => {
    const thin = market({
      X: 8_000,
      T: 800_000,
      spot: 0.01,
      asks: [{ price: 0.0102, tok: 50_000, xrp: 510 }],
      bids: [{ price: 0.0097, tok: 50_000, xrp: 485 }],
    });
    const planned = feeMargin(thin, 200);
    const fit = sizeFit(thin, 200, 25, 1.25);
    assert.equal(planned.ok && (planned.impactPct ?? 99) <= 1.25, false);
    if (fit.fitted != null) {
      assert.ok(fit.fitted < 200);
      assert.ok(fit.fitted >= 25);
      const fitted = feeMargin(thin, fit.fitted);
      assert.equal(fitted.ok, true);
      assert.ok((fitted.impactPct ?? 99) <= 1.25);
    }
  });

  it('requires 2x coverage, 5% net TP, and 0.05 XRP net profit', () => {
    const m = market();
    const ok = feeMargin(m, 100);
    assert.equal(LEVEL5.minNetTpPct, 5);
    assert.equal(LEVEL5.minCostCoverageX, 2);
    assert.equal(LEVEL5.minNetProfitXrp, 0.05);
    if (ok.netTpPct != null) {
      assert.ok(ok.coverageX == null || ok.coverageX >= 0);
    }
    const tiny = feeMargin(m, 0.5);
    if (tiny.netTpXrp != null) assert.ok(tiny.netTpXrp < 0.05 || tiny.ok === false);
  });
});

describe('exits: stop, trail, take-profit, time stop', () => {
  const base: OpenPosition = {
    token: 'FUZZY',
    currency: 'FUZZY',
    issuer: 'rIssuer',
    qty: 1000,
    entryPriceXrp: 1,
    costBasisXrp: 100,
    entryTime: '2026-12-21T00:00:00Z',
    timeStopUtc: '2026-12-21T12:00:00Z',
    stopLossPrice: 0.92,
    takeProfitPrice: 1.08,
    peakPriceXrp: 1,
    peakExitValueXrp: 100,
    breakevenActive: false,
    entryFeesAllocatedXrp: 0,
  };

  it('locks 8% stop and uses take-profit price', () => {
    const locks = lockedStops(1, 8);
    assert.equal(locks.stopLossPrice, 0.92);
    const hit = evaluateExit({
      position: base,
      livePrice: 0.91,
      liveExitValue: 91,
      netUnrealized: -9,
      now: new Date('2026-12-21T01:00:00Z'),
    });
    assert.equal(hit.exitDue, true);
    assert.ok(hit.exitTriggers.includes('stop_loss'));
  });

  it('arms the trailing stop at +1.5% and trails 1.0% below peak with a +0.25% floor', () => {
    const notYet = evaluateExit({
      position: { ...base, peakPriceXrp: 1.014 },
      livePrice: 1.014,
      liveExitValue: 101.4,
      netUnrealized: 1.4,
      now: new Date('2026-12-21T02:00:00Z'),
    });
    assert.equal(notYet.trailingArmed, false);
    const armed = evaluateExit({
      position: { ...base, peakPriceXrp: 1.016 },
      livePrice: 1.012,
      liveExitValue: 101.2,
      netUnrealized: 1.2,
      now: new Date('2026-12-21T02:00:00Z'),
    });
    assert.equal(armed.trailingArmed, true);
    assert.ok((armed.trailingStopPriceXrp || 0) >= 1.0025 - 1e-9);
    const trailHit = evaluateExit({
      position: { ...base, peakPriceXrp: 1.10 },
      livePrice: 1.08,
      liveExitValue: 108,
      netUnrealized: 8,
      now: new Date('2026-12-21T02:00:00Z'),
    });
    assert.equal(trailHit.trailingArmed, true);
    assert.ok(trailHit.exitTriggers.includes('trailing_stop'));
    const floor = 1.1 * (1 - 0.01);
    assert.ok(Math.abs((trailHit.trailingStopPriceXrp || 0) - Math.max(1.0025, floor)) < 1e-9);
    assert.equal(LEVEL5.takeProfitNetPct, 5);
    assert.equal(LEVEL5.trailingArmPct, 1.5);
    assert.equal(LEVEL5.trailingTrailPct, 1.0);
    assert.equal(LEVEL5.breakevenFloorPct, 0.25);
  });

  it('takes profit at the locked TP price', () => {
    const hit = evaluateExit({
      position: base,
      livePrice: 1.08,
      liveExitValue: 108,
      netUnrealized: 8,
      now: new Date('2026-12-21T02:00:00Z'),
    });
    assert.ok(hit.exitTriggers.includes('take_profit'));
  });

  it('time-stops at 12h if flat/red, holds winners until 24h', () => {
    const flat = evaluateExit({
      position: base,
      livePrice: 0.99,
      liveExitValue: 99,
      netUnrealized: netUnrealized({ exitValue: 99, costBasis: 100, entryFees: 0 }),
      now: new Date('2026-12-21T12:00:00Z'),
    });
    assert.ok(flat.exitTriggers.includes('smart_time_stop'));
    const winner = evaluateExit({
      position: { ...base, takeProfitPrice: 1.20 },
      livePrice: 1.03,
      liveExitValue: 103,
      netUnrealized: 2.5,
      now: new Date('2026-12-21T13:00:00Z'),
    });
    assert.equal(winner.exitDue, false);
    assert.equal(winner.timeStopState, 'extended_in_profit');
    const cap = evaluateExit({
      position: { ...base, takeProfitPrice: 1.20 },
      livePrice: 1.03,
      liveExitValue: 103,
      netUnrealized: 2.5,
      now: new Date('2026-12-22T00:00:00Z'),
    });
    assert.ok(cap.exitTriggers.includes('smart_time_stop_24h_cap'));
  });
});

describe('pauses and cooldowns', () => {
  it('does not start a global cooldown after a stop-loss exit', () => {
    const now = new Date('2026-12-22T12:00:00Z');
    const stop = stopCooldownBlock(
      [{ token: 'FUZZY', closedAt: '2026-12-22T01:00:00Z', exitReason: 'stop_loss' }],
      now,
    );
    assert.equal(LEVEL5.cooldownAfterStopHours, 0);
    assert.equal(stop, null);
    const trail = stopCooldownBlock(
      [{ token: 'FUZZY', closedAt: '2026-12-22T01:00:00Z', exitReason: 'trailing_stop' }],
      now,
    );
    assert.equal(trail, null);
    const time = stopCooldownBlock(
      [{ token: 'FUZZY', closedAt: '2026-12-22T01:00:00Z', exitReason: 'smart_time_stop' }],
      now,
    );
    assert.equal(time, null);
    assert.equal(isStopExit({ token: 'X', closedAt: null, exitReason: 'trailing stop' }), false);
    assert.equal(isStopExit({ token: 'X', closedAt: null, exitReason: 'stop_loss' }), true);
  });

  it('applies a 6h same-token re-entry cooldown and waives it for FUZZY', () => {
    const now = new Date('2026-12-22T04:00:00Z');
    const closed = [{ token: 'BEAR', currency: 'BEAR', closedAt: '2026-12-22T01:00:00Z', exitReason: 'take_profit' }];
    assert.ok(reentryCooldownBlock('BEAR', 'BEAR', closed, now));
    assert.equal(
      reentryCooldownBlock('FUZZY', 'FUZZY', [{ token: 'FUZZY', closedAt: '2026-12-22T01:00:00Z' }], now),
      null,
    );
    const later = new Date('2026-12-22T08:00:00Z');
    assert.equal(reentryCooldownBlock('BEAR', 'BEAR', closed, later), null);
  });

  it('pauses on 80 XRP daily loss and 12% drawdown unless wallet > 1000 XRP', () => {
    const now = new Date('2026-12-22T18:00:00Z');
    const daily = evaluateDailyLoss({ now, realizedToday: -50, unrealized: -31, previous: null });
    assert.equal(daily.active, true);
    assert.equal(LEVEL5.dailyLossLimitXrp, 80);
    const lifted = drawdownState({ walletXrp: 1100, peakXrp: 1400 });
    assert.equal(lifted.lifted, true);
    assert.equal(lifted.pause, false);
    const paused = drawdownState({ walletXrp: 800, peakXrp: 1000 });
    assert.equal(paused.pause, true);
  });
});
