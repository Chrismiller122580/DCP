import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { encode } from 'ripple-binary-codec';
import { iouSignificantDigits, issuedAmount, roundXrplIou } from './xrplIou';

function encodeOffer(value: string) {
  return encode({
    TransactionType: 'OfferCreate',
    Account: 'rHb9CJAWyB4rj91VRWn96DkukG4bwdtyTh',
    TakerGets: '25000000',
    TakerPays: { currency: 'USD', issuer: 'rPT1Sjq2YGrBMTttX4GZHjKu9dyfzbpAYe', value },
    Fee: '12',
    Sequence: 1,
    SigningPubKey: 'ED' + '0'.repeat(64),
  });
}

describe('XRPL IOU 16-significant-digit rounding', () => {
  it('rounds values that would otherwise fail with Decimal precision out of range', () => {
    assert.throws(() => encodeOffer('1.2345678901234567'), /Decimal precision out of range/);
    const rounded = roundXrplIou('1.2345678901234567');
    assert.equal(iouSignificantDigits(rounded) <= 16, true);
    assert.doesNotThrow(() => encodeOffer(rounded));
  });

  it('keeps repeating quotes and large notionals inside 16 significant digits', () => {
    for (const sample of [1 / 3, 2487.234234234234, 12345678901234567, 0.000000123456789012345, 1e-20]) {
      const rounded = roundXrplIou(sample);
      assert.equal(iouSignificantDigits(rounded) <= 16, true, rounded);
      assert.doesNotThrow(() => encodeOffer(rounded), rounded);
    }
  });

  it('builds issued amounts with a rounded value field', () => {
    const amount = issuedAmount('FUZZY', 'rPT1Sjq2YGrBMTttX4GZHjKu9dyfzbpAYe', 1 / 3);
    assert.equal(amount.value, '0.3333333333333333');
    assert.doesNotThrow(() => encodeOffer(amount.value));
  });
});
