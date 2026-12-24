import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { offerCreateBuyXrp, validate, validateOfferCreateBuySize } from './rules';

describe('signer trade size', () => {
  it('derives buy XRP from OfferCreate TakerGets drops', () => {
    const tx = {
      TransactionType: 'OfferCreate',
      TakerGets: '25000000',
      TakerPays: { currency: 'FUZZY', issuer: 'rIssuer', value: '100' },
    };
    assert.equal(offerCreateBuyXrp(tx), 25);
    assert.equal(validateOfferCreateBuySize(tx).ok, true);
  });

  it('rejects a 0.001 XRP buy from the transaction even without amountXrp', () => {
    const tx = {
      TransactionType: 'OfferCreate',
      TakerGets: '1000',
      TakerPays: { currency: 'FUZZY', issuer: 'rIssuer', value: '1' },
    };
    const size = validateOfferCreateBuySize(tx);
    assert.equal(size.ok, false);
    if (!size.ok) assert.equal(size.code, 'TRADE_TOO_SMALL');
  });

  it('requires amountXrp for entry validation', () => {
    const result = validate({
      kind: 'entry',
      source: 'panel_buy',
      mode: 'auto',
      signingEnabled: true,
    });
    assert.equal(result.ok, false);
    if (!result.ok) assert.equal(result.code, 'TRADE_TOO_SMALL');
  });
});
