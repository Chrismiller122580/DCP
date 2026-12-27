import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  countedOpenDeskPositions,
  formatDustHoldingsLabel,
  formatOpenPositionsLabel,
  holdingValueXrp,
  isCountedOpenDeskPosition,
  isWalletHoldingsDust,
  openPositionLimitFromStatus,
  splitWalletHoldings,
  trackedOpenPositionKeys,
} from './walletHoldingsDust';

const sealOpen = {
  token: 'SEAL',
  currency: 'SEAL',
  issuer: 'rSealIssuer111111111111111111111111',
  amount: 85000,
  valueXrp: 107.18,
  cost_basis_xrp: 112.11,
  status: 'open',
};

const rlusdDust = {
  token: 'RLUSD',
  currency: 'RLUSD',
  amount: 0.000764,
  valueXrp: 0.0009,
  cost_basis_xrp: 0,
  status: 'open',
};

const leftoverBag = {
  token: 'FUZZY',
  amount: 1200,
  valueXrp: 0.04,
  cost_basis_xrp: 0,
  status: 'open',
};

describe('holdingValueXrp', () => {
  it('reads numeric marks, snake_case fields, and formatted display strings', () => {
    assert.equal(holdingValueXrp({ token: 'SEAL', valueXrp: 107.18 }), 107.18);
    assert.equal(holdingValueXrp({ token: 'SEAL', value_xrp: '12.5' }), 12.5);
    assert.equal(holdingValueXrp({ token: 'SEAL', valueXrp: '0.04 XRP' }), 0.04);
    assert.equal(holdingValueXrp({ token: 'SEAL', markXrp: 0.09, valueXrp: '' }), 0.09);
  });

  it('returns null when a non-tracked line has no XRP valuation', () => {
    assert.equal(holdingValueXrp({ token: 'DROP', amount: '158.02', valueXrp: '' }), null);
    assert.equal(holdingValueXrp({ token: 'DROP', amount: '158.02' }), null);
  });
});

describe('wallet holdings dust split', () => {
  it('keeps XRP, bags worth at least 0.1 XRP, and open desk positions visible', () => {
    const rows = [
      { token: 'XRP', amount: '1331.78', markXrp: 1331.78 },
      { token: 'SEAL', amount: 85000, markXrp: 107.18 },
      { token: 'ARMY', amount: 10, markXrp: 0.1 },
      { token: 'RLUSD', amount: 0.000764, markXrp: 0.0009 },
      { token: 'FUZZY', amount: 1200, markXrp: 0.04 },
    ];
    const split = splitWalletHoldings(rows, [sealOpen, rlusdDust, leftoverBag]);
    assert.deepEqual(split.visible.map((row) => row.token), ['XRP', 'SEAL', 'ARMY']);
    assert.deepEqual(split.dust.map((row) => row.token), ['RLUSD', 'FUZZY']);
    assert.equal(Number(split.dustValueXrp.toFixed(4)), 0.0409);
  });

  it('keeps an open desk position visible when the mark is missing or temporarily under 0.1', () => {
    const crashed = { ...sealOpen, valueXrp: 0.03 };
    const unmarked = { token: 'PHNIX', amount: 50, cost_basis_xrp: 40, status: 'open' };
    const split = splitWalletHoldings(
      [
        { token: 'XRP', amount: '10' },
        { token: 'SEAL', amount: 85000, markXrp: 0.03 },
        { token: 'PHNIX', amount: 50 },
      ],
      [crashed, unmarked],
    );
    assert.deepEqual(split.visible.map((row) => row.token), ['XRP', 'SEAL', 'PHNIX']);
    assert.equal(split.dust.length, 0);
  });

  it('does not hide or crash on an unvalued non-tracked token', () => {
    const split = splitWalletHoldings(
      [
        { token: 'XRP', amount: '10' },
        { token: 'DROP', amount: '158.02', valueXrp: '' },
      ],
      [],
    );
    assert.deepEqual(split.visible.map((row) => row.token), ['XRP', 'DROP']);
    assert.equal(split.dust.length, 0);
    assert.equal(isWalletHoldingsDust({ token: 'DROP', valueXrp: '' }, new Set()), false);
  });
});

describe('dust toggle label', () => {
  it('uses singular token and <0.01 XRP when the summed dust is tiny', () => {
    assert.equal(formatDustHoldingsLabel(1, 0.004), 'Dust (1 token · <0.01 XRP)');
  });

  it('uses plural tokens and a formatted total at or above 0.01 XRP', () => {
    assert.equal(formatDustHoldingsLabel(11, 0.004), 'Dust (11 tokens · <0.01 XRP)');
    assert.equal(formatDustHoldingsLabel(3, 0.04), 'Dust (3 tokens · 0.04 XRP)');
  });
});

describe('open desk position count', () => {
  it('counts tracked open trades and skips untracked sub-0.1 XRP dust', () => {
    const counted = countedOpenDeskPositions([sealOpen, rlusdDust, leftoverBag]);
    assert.deepEqual(counted.map((row) => row.token), ['SEAL']);
    assert.equal(isCountedOpenDeskPosition(leftoverBag), false);
    assert.equal(isCountedOpenDeskPosition(sealOpen), true);
  });

  it('still counts an open trade whose mark is temporarily unavailable', () => {
    const unmarked = { token: 'PHNIX', amount: 50, cost_basis_xrp: 40, status: 'open' };
    assert.equal(isCountedOpenDeskPosition(unmarked), true);
    assert.equal(countedOpenDeskPositions([unmarked, rlusdDust]).length, 1);
    assert.equal(trackedOpenPositionKeys([unmarked]).has('PHNIX'), true);
  });

  it('formats the count with a status limit when present', () => {
    assert.equal(formatOpenPositionsLabel(0, 5), 'Open positions: 0 / 5');
    assert.equal(formatOpenPositionsLabel(2, 5), 'Open positions: 2 / 5');
    assert.equal(formatOpenPositionsLabel(2, null), 'Open positions: 2');
    assert.equal(openPositionLimitFromStatus({ maxHoldings: 5 }), 5);
    assert.equal(openPositionLimitFromStatus({ limits: { max_open_positions: 4 } }), 4);
    assert.equal(openPositionLimitFromStatus({ balance: 10 }), null);
  });
});
