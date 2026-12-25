import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { MAX_TRADE_XRP } from '../signer/rules';
import { evaluateExit } from './exits';
import { plannedSize } from './market';
import { alignedCooldownHours, alignedMaxHoldings, LEVEL5, maxOpenSlots } from './rules';
import { classifyExitKind, collectExitReasons, evaluateSellGuard } from './sellGuard';
import type { OpenPosition } from './types';

const COST = 100;

function guard(over: Partial<Parameters<typeof evaluateSellGuard>[0]> = {}) {
  return evaluateSellGuard({
    proceedsXrp: 99.6,
    costSliceXrp: COST,
    limitPrice: 0.996,
    stopLossPrice: 0.92,
    ...over,
  });
}

describe('bounded-loss /execute sell guard', () => {
  it('reads exit reason from the documented request fields', () => {
    assert.deepEqual(collectExitReasons({ exitReason: 'smart_time_stop' }), ['smart_time_stop']);
    assert.deepEqual(collectExitReasons({ exit_reason: 'time_stop_24h' }), ['time_stop_24h']);
    assert.deepEqual(collectExitReasons({ metadata: { exitReason: 'stop_loss' } }), ['stop_loss']);
    assert.deepEqual(collectExitReasons({ exitTriggers: ['smart_time_stop_24h_cap'] }), ['smart_time_stop_24h_cap']);
    assert.equal(classifyExitKind(['smart_time_stop']), 'time_stop');
    assert.equal(classifyExitKind(['time_stop']), 'time_stop');
    assert.equal(classifyExitKind(['smart_time_stop'], { ageHours: 24 }), 'hard_cap');
    assert.equal(classifyExitKind(['hard_time_stop']), 'hard_cap');
    assert.equal(classifyExitKind(['stop_loss']), 'stop_loss');
    assert.equal(classifyExitKind(['momentum_6h_exit']), 'momentum_6h');
    assert.equal(classifyExitKind(['partial_take_profit_3pct']), 'take_profit');
  });

  it('allows a smart time-stop up to 2% below cost', () => {
    const ok = guard({
      proceedsXrp: 98.1,
      body: { kind: 'exit', source: 'desk_exit_rule', exitReason: 'smart_time_stop' },
    });
    assert.equal(ok.ok, true);
    if (ok.ok) {
      assert.equal(ok.belowCost, true);
      assert.equal(ok.exitKind, 'time_stop');
      assert.equal(ok.maxLossPct, 2);
    }
    const tooDeep = guard({
      proceedsXrp: 97.9,
      body: { exitReason: 'time_stop' },
    });
    assert.equal(tooDeep.ok, false);
    if (!tooDeep.ok) assert.equal(tooDeep.code, 'SELL_LOSS_TOO_DEEP');
  });

  it('allows 24h hard-cap exits below cost within the stop/slip ceiling', () => {
    const ok = guard({
      proceedsXrp: 94,
      body: { exitReason: 'time_stop_24h', metadata: { exitReason: 'smart_time_stop_24h_cap' } },
    });
    assert.equal(ok.ok, true);
    if (ok.ok) assert.equal(ok.exitKind, 'hard_cap');
    const alias = guard({
      proceedsXrp: 93.5,
      body: { why: 'hard_time_stop' },
    });
    assert.equal(alias.ok, true);
    const tooDeep = guard({
      proceedsXrp: 88,
      body: { exitReason: 'smart_time_stop_24h_cap' },
    });
    assert.equal(tooDeep.ok, false);
    if (!tooDeep.ok) {
      assert.equal(tooDeep.code, 'SELL_LOSS_TOO_DEEP');
      assert.equal(tooDeep.maxLossPct, LEVEL5.stopAndCapMaxLossPct);
    }
  });

  it('allows stop-loss exits below cost within the safety ceiling', () => {
    const ok = guard({
      proceedsXrp: 91.5,
      limitPrice: 0.915,
      stopLossPrice: 0.92,
      body: { exitReason: 'stop_loss' },
    });
    assert.equal(ok.ok, true);
    if (ok.ok) assert.equal(ok.exitKind, 'stop_loss');
    const viaStopPrice = guard({
      proceedsXrp: 91.8,
      limitPrice: 0.918,
      stopLossPrice: 0.92,
    });
    assert.equal(viaStopPrice.ok, true);
  });

  it('rejects unreasoned sells below cost', () => {
    const blocked = guard({
      proceedsXrp: 97,
      limitPrice: 0.97,
      stopLossPrice: 0.92,
      body: { kind: 'exit', source: 'panel_sell' },
    });
    assert.equal(blocked.ok, false);
    if (!blocked.ok) {
      assert.equal(blocked.code, 'SELL_BELOW_COST');
      assert.equal(blocked.exitKind, 'unknown');
    }
  });

  it('still allows sells at or above the near-cost floor without a reason', () => {
    const ok = guard({ proceedsXrp: 99.6, body: {} });
    assert.equal(ok.ok, true);
    if (ok.ok) assert.equal(ok.belowCost, false);
  });

  it('allows a 6h momentum exit up to 4% below cost', () => {
    const ok = guard({
      proceedsXrp: 96.1,
      body: { kind: 'exit', source: 'desk_exit_rule', exitReason: 'momentum_6h_exit' },
    });
    assert.equal(ok.ok, true);
    if (ok.ok) {
      assert.equal(ok.belowCost, true);
      assert.equal(ok.exitKind, 'momentum_6h');
      assert.equal(ok.maxLossPct, 4);
    }
    const typical = guard({
      proceedsXrp: 98.4,
      body: { exitTriggers: ['momentum_6h_exit'] },
    });
    assert.equal(typical.ok, true);
    const tooDeep = guard({
      proceedsXrp: 95.9,
      body: { exitReason: 'momentum_6h_exit' },
    });
    assert.equal(tooDeep.ok, false);
    if (!tooDeep.ok) {
      assert.equal(tooDeep.code, 'SELL_LOSS_TOO_DEEP');
      assert.equal(tooDeep.maxLossPct, LEVEL5.momentumExitMaxLossPct);
    }
  });

  it('lets partial_take_profit_3pct and other partial sells above cost pass cleanly', () => {
    const partial = guard({
      proceedsXrp: 103,
      body: { kind: 'exit', source: 'desk_exit_rule', exitReason: 'partial_take_profit_3pct' },
    });
    assert.equal(partial.ok, true);
    if (partial.ok) {
      assert.equal(partial.belowCost, false);
      assert.equal(partial.exitKind, 'take_profit');
    }
    const half = evaluateSellGuard({
      proceedsXrp: 51.5,
      costSliceXrp: 50,
      limitPrice: 1.03,
      body: { exitReason: 'partial_take_profit_3pct', tokens: 500 },
    });
    assert.equal(half.ok, true);
    if (half.ok) assert.equal(half.belowCost, false);
  });
});

describe('Level 5 size, slots, and cooldown alignment', () => {
  it('caps planned size at 400 XRP', () => {
    assert.equal(LEVEL5.maxPositionXrp, 400);
    assert.equal(MAX_TRADE_XRP, 400);
    assert.equal(plannedSize(2000), 400);
    assert.equal(plannedSize(900), 360);
  });

  it('opens a 5th slot only when spendable XRP is over 600', () => {
    assert.equal(maxOpenSlots(600), 4);
    assert.equal(maxOpenSlots(600.01), 5);
    assert.equal(maxOpenSlots(930), 5);
    assert.equal(maxOpenSlots(null), 4);
    assert.equal(alignedMaxHoldings(undefined), 4);
    assert.equal(alignedMaxHoldings(3), 4);
    assert.equal(maxOpenSlots(700, 3), 5);
    assert.equal(alignedCooldownHours(undefined), 0);
    assert.equal(LEVEL5.cooldownAfterStopHours, 0);
  });
});

describe('trailing stop +1.25% arm', () => {
  const base: OpenPosition = {
    token: 'FUZZY',
    currency: 'FUZZY',
    issuer: 'rIssuer',
    qty: 1000,
    entryPriceXrp: 1,
    costBasisXrp: 100,
    entryTime: '2026-12-21T00:00:00Z',
    timeStopUtc: '2026-12-21T12:00:00Z',
    stopLossPrice: 0.945,
    takeProfitPrice: 1.05,
    peakPriceXrp: 1,
    peakExitValueXrp: 100,
    breakevenActive: false,
    entryFeesAllocatedXrp: 0,
  };

  it('does not arm at +1.2% and arms at +1.25% with a 0.9% trail', () => {
    const cold = evaluateExit({
      position: { ...base, peakPriceXrp: 1.012 },
      livePrice: 1.012,
      liveExitValue: 101.2,
      netUnrealized: 1.2,
      now: new Date('2026-12-21T02:00:00Z'),
    });
    assert.equal(cold.trailingArmed, false);
    const armed = evaluateExit({
      position: { ...base, peakPriceXrp: 1.0125 },
      livePrice: 1.0125,
      liveExitValue: 101.25,
      netUnrealized: 1.25,
      now: new Date('2026-12-21T02:00:00Z'),
    });
    assert.equal(armed.trailingArmed, true);
    const trail = evaluateExit({
      position: { ...base, peakPriceXrp: 1.04 },
      livePrice: 1.030,
      liveExitValue: 103.0,
      netUnrealized: 3.0,
      now: new Date('2026-12-21T02:00:00Z'),
    });
    assert.ok(trail.exitTriggers.includes('trailing_stop'));
    assert.ok(Math.abs((trail.trailingStopPriceXrp || 0) - 1.04 * 0.991) < 1e-9);
  });
});
