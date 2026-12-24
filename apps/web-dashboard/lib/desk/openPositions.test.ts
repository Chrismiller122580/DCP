import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  DUST_XRP,
  isDustPosition,
  isOpenTradePosition,
  isSellPending,
  openTradePositions,
  positionKey,
  positionToken,
  sellRequestFor,
} from './openPositions';
import { evaluatePanel, parsePanel } from './panel';

const rlusdDust = {
  token: 'RLUSD',
  currency: 'RLUSD',
  issuer: 'rMxCKbEDwqr76QuheSUMdEGf4B9xJ8m5De',
  amount: 0.000764,
  valueXrp: 0.0009,
  cost_basis_xrp: 0,
  status: 'open',
  pnl: 0,
};

const sealOpen = {
  token: 'SEAL',
  currency: 'SEAL',
  issuer: 'rSealIssuer111111111111111111111111',
  amount: 85000,
  valueXrp: 107.18,
  cost_basis_xrp: 112.11,
  status: 'open',
  pnl: -4.92,
  stop_loss_price: 0.000001258,
  take_profit_price: 0.000001497,
};

describe('open position dust filter', () => {
  it('hides the RLUSD leftover that marks at 0 XRP with no cost basis', () => {
    assert.equal(isDustPosition(rlusdDust), true);
    assert.equal(isOpenTradePosition(rlusdDust), false);
    assert.equal(isOpenTradePosition({ ...rlusdDust, valueXrp: 0, cost_basis_xrp: 0 }), false);
  });

  it('keeps a real SEAL trade with cost basis and XRP value', () => {
    assert.equal(isDustPosition(sealOpen), false);
    assert.equal(isOpenTradePosition(sealOpen), true);
  });

  it('keeps a position with cost basis even if the mark is under the dust line', () => {
    assert.equal(isOpenTradePosition({ ...sealOpen, valueXrp: 0.002, cost_basis_xrp: 5 }), true);
  });

  it('keeps a marked bag at or above 0.01 XRP even when cost is missing', () => {
    assert.equal(isOpenTradePosition({ token: 'FUZZY', amount: 10, valueXrp: DUST_XRP, status: 'open' }), true);
  });

  it('drops dust from the OPEN card list and leaves SEAL', () => {
    const shown = openTradePositions([rlusdDust, sealOpen]);
    assert.deepEqual(shown.map((row) => row.token), ['SEAL']);
  });
});

describe('per-position Sell targeting', () => {
  it('builds a SEAL sell payload from the SEAL card, never the first RLUSD card', () => {
    const book = [rlusdDust, sealOpen];
    const clicked = book[1];
    const sell = sellRequestFor(clicked, 'sell');
    const sellNow = sellRequestFor(clicked, 'sell_now');
    assert.equal(sell?.value, 'SEAL');
    assert.equal(sell?.extra.token, 'SEAL');
    assert.equal(sell?.extra.issuer, sealOpen.issuer);
    assert.equal(sellNow?.value, 'SEAL');
    assert.notEqual(sell?.value, book[0].token);
    assert.notEqual(sellNow?.value, positionToken(book[0]));
  });

  it('keys pending Sell state to the clicked position only', () => {
    const pending = { [positionKey(sealOpen)]: true };
    assert.equal(isSellPending(pending, sealOpen), true);
    assert.equal(isSellPending(pending, rlusdDust), false);
    assert.notEqual(positionKey(sealOpen), positionKey(rlusdDust));
  });

  it('does not reuse one token when two cards share a render pass', () => {
    const first = sellRequestFor(rlusdDust, 'sell');
    const second = sellRequestFor(sealOpen, 'sell');
    assert.equal(first?.value, 'RLUSD');
    assert.equal(second?.value, 'SEAL');
  });
});

describe('panel sell parse uses the named token', () => {
  it('reads SEAL from a sell click even when value was the first card', () => {
    const parsed = parsePanel({
      action: 'sell',
      value: 'RLUSD',
      token: 'SEAL',
      pending: true,
    });
    assert.equal(parsed?.action, 'sell');
    assert.equal(parsed?.value, 'SEAL');
    const decision = evaluatePanel({
      req: parsed!,
      openCount: 2,
      scan: [],
      globalBlocks: [],
      mode: 'shadow',
    });
    assert.equal(decision.token, 'SEAL');
  });

  it('prefers the explicit token field on sell_now', () => {
    const parsed = parsePanel({
      action: 'sell_now',
      value: 'RLUSD',
      token: 'SEAL',
      pending: true,
    });
    assert.equal(parsed?.value, 'SEAL');
  });

  it('refuses a sell with no token instead of defaulting to the first open card', () => {
    const parsed = parsePanel({ action: 'sell', pending: true });
    const decision = evaluatePanel({
      req: parsed!,
      openCount: 2,
      scan: [],
      globalBlocks: [],
      mode: 'shadow',
    });
    assert.equal(decision.ok, false);
  });
});
