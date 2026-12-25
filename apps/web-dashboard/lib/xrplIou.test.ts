import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  formatXrplIouValue,
  iouSignificantDigitCount,
  normalizeOfferCreateIouAmounts,
  XRPL_IOU_SIGNIFICANT_DIGITS,
} from './xrplIou';

describe('XRPL IOU 16-significant-digit helper', () => {
  it('caps the known Decimal precision out of range value at 16 significant digits', () => {
    const raw = '65142484.01067985538983650216';
    const rounded = formatXrplIouValue(raw);
    const truncated = formatXrplIouValue(raw, { roundDown: true });
    assert.equal(XRPL_IOU_SIGNIFICANT_DIGITS, 16);
    assert.ok(iouSignificantDigitCount(rounded) <= 16);
    assert.ok(iouSignificantDigitCount(truncated) <= 16);
    assert.equal(truncated, '65142484.01067985');
    assert.equal(rounded, '65142484.01067986');
    assert.notEqual(raw, rounded);
  });

  it('leaves already-valid 16-digit amounts unchanged', () => {
    assert.equal(formatXrplIouValue('100'), '100');
    assert.equal(formatXrplIouValue('1.25'), '1.25');
    assert.equal(formatXrplIouValue('65142484.01067985'), '65142484.01067985');
    assert.equal(formatXrplIouValue(0), '0');
  });

  it('roundDown truncates instead of rounding the 17th digit up', () => {
    assert.equal(formatXrplIouValue('1.2345678901234567', { roundDown: true }), '1.234567890123456');
    assert.equal(formatXrplIouValue('1.2345678901234567'), '1.234567890123457');
  });

  it('normalizes OfferCreate issued-currency TakerPays and TakerGets values', () => {
    const buy = normalizeOfferCreateIouAmounts({
      TransactionType: 'OfferCreate',
      TakerPays: { currency: 'FUZZY', issuer: 'rIssuer', value: '65142484.01067985538983650216' },
      TakerGets: '250000000',
    });
    assert.equal((buy.TakerPays as { value: string }).value, '65142484.01067985');
    assert.equal(buy.TakerGets, '250000000');

    const sell = normalizeOfferCreateIouAmounts({
      TransactionType: 'OfferCreate',
      TakerPays: '97000000',
      TakerGets: { currency: 'FUZZY', issuer: 'rIssuer', value: '65142484.01067985538983650216' },
    });
    assert.equal((sell.TakerGets as { value: string }).value, '65142484.01067985');
    assert.equal(sell.TakerPays, '97000000');
  });
});
