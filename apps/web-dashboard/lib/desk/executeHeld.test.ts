import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  EXECUTE_HELD_DUST_XRP,
  alreadyHeldForExecute,
  countedHeldPositions,
  countsAsHeldBalance,
  findStoredHeldRow,
  heldAmountForBuy,
  isConfirmedDustValue,
  liveHoldingValueXrp,
  walletLineAmount,
} from './executeHeld';
import type { Market } from './types';

const FUZZY_DUST_QTY = 2.780890001;
const FUZZY_PRICE_XRP = 0.00005776;
const FUZZY_DUST_VALUE_XRP = FUZZY_DUST_QTY * FUZZY_PRICE_XRP;

function marketAt(price: number): Market {
  return {
    X: 1_000_000,
    T: 1_000_000 / price,
    fee: 0,
    spot: price,
    asks: [{ price, tok: 1e12, xrp: 1e12 * price }],
    bids: [{ price, tok: 1e12, xrp: 1e12 * price }],
  };
}

describe('/execute ALREADY_HELD dust policy', () => {
  it('still treats a real holding worth at least 0.1 XRP as already held', () => {
    const amount = 4000;
    const liveValueXrp = liveHoldingValueXrp(amount, marketAt(FUZZY_PRICE_XRP));
    assert.ok(liveValueXrp != null && liveValueXrp >= EXECUTE_HELD_DUST_XRP);
    assert.equal(alreadyHeldForExecute({ amount, liveValueXrp }), true);
    assert.equal(countsAsHeldBalance(amount, 0.1), true);
  });

  it('does not treat residual FUZZY dust under 0.1 XRP as already held', () => {
    const liveValueXrp = liveHoldingValueXrp(FUZZY_DUST_QTY, marketAt(FUZZY_PRICE_XRP));
    assert.ok(liveValueXrp != null);
    assert.ok(Math.abs((liveValueXrp as number) - FUZZY_DUST_VALUE_XRP) < 1e-9);
    assert.ok((liveValueXrp as number) < EXECUTE_HELD_DUST_XRP);
    assert.equal(Number(FUZZY_DUST_VALUE_XRP.toFixed(5)), 0.00016);
    assert.equal(isConfirmedDustValue(liveValueXrp), true);
    assert.equal(alreadyHeldForExecute({ amount: FUZZY_DUST_QTY, liveValueXrp }), false);
  });

  it('still blocks an unvalued non-zero balance', () => {
    assert.equal(liveHoldingValueXrp(FUZZY_DUST_QTY, null), null);
    assert.equal(alreadyHeldForExecute({ amount: FUZZY_DUST_QTY, liveValueXrp: null }), true);
    assert.equal(countsAsHeldBalance(12, undefined), true);
    assert.equal(isConfirmedDustValue(null), false);
  });

  it('does not count confirmed dust toward the /execute open-position cap', () => {
    const real = { token: 'SEAL', amount: 85000, status: 'open' };
    const dust = { token: 'FUZZY', amount: FUZZY_DUST_QTY, status: 'open' };
    const unvalued = { token: 'DROP', amount: 158.02, status: 'open' };
    const counted = countedHeldPositions([real, dust, unvalued], (row) => {
      if (row.token === 'SEAL') return 107.18;
      if (row.token === 'FUZZY') return FUZZY_DUST_VALUE_XRP;
      return null;
    });
    assert.deepEqual(counted.map((row) => row.token), ['SEAL', 'DROP']);
  });

  it('reads leftover wallet dust and stored leftover quantity for the buy token', () => {
    const stored = findStoredHeldRow(
      [{ token: 'FUZZY', amount: FUZZY_DUST_QTY, status: 'open' }],
      'FUZZY',
    );
    const walletAmount = walletLineAmount(
      [{ currency: 'FUZZY', account: 'rFuzzyIssuer', balance: String(FUZZY_DUST_QTY) }],
      'FUZZY',
      'rFuzzyIssuer',
    );
    assert.equal(heldAmountForBuy({ stored, walletAmount }), FUZZY_DUST_QTY);
  });
});
