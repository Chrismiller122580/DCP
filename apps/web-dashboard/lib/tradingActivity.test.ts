import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { parseActivityRow, parseXrplAmount, roundXrp } from './tradingActivity';

const WALLET = 'rNBYkS1ZHSekLLoFHGAvbTtgAaXXi9Fm71';
const FUZZY = '46555A5A59000000000000000000000000000000';

describe('parseXrplAmount', () => {
  it('converts XRP drops and decodes issued tokens', () => {
    assert.deepEqual(parseXrplAmount('198'), { amount: 0.000198, token: 'XRP' });
    assert.deepEqual(parseXrplAmount({ currency: FUZZY, value: '13.4809', issuer: 'rIssuer' }), {
      amount: 13.4809,
      token: 'FUZZY',
    });
  });
});

describe('parseActivityRow', () => {
  it('reads Payment delivered_amount for API v2 DeliverMax inbound dust', () => {
    const row = parseActivityRow({
      hash: 'PAY1',
      tx: {
        TransactionType: 'Payment',
        Account: 'rSender',
        Destination: WALLET,
        DeliverMax: '198',
        date: 0,
      },
      meta: { TransactionResult: 'tesSUCCESS', delivered_amount: '198' },
    }, WALLET);
    assert.equal(row.type, 'Payment');
    assert.equal(row.token, 'XRP');
    assert.equal(row.amount, 0.000198);
  });

  it('reads issued-token Payment amounts and decoded currency', () => {
    const row = parseActivityRow({
      hash: 'PAY2',
      tx: {
        TransactionType: 'Payment',
        Account: 'rSender',
        Destination: WALLET,
        DeliverMax: { currency: 'SLT', issuer: 'rIssuer', value: '13.4809' },
        date: 0,
      },
      meta: {
        TransactionResult: 'tesSUCCESS',
        delivered_amount: { currency: 'SLT', issuer: 'rIssuer', value: '13.4809' },
      },
    }, WALLET);
    assert.equal(row.token, 'SLT');
    assert.equal(row.amount, 13.4809);
  });

  it('uses OfferCreate metadata fills instead of offer limits', () => {
    const row = parseActivityRow({
      hash: 'OFF1',
      tx: {
        TransactionType: 'OfferCreate',
        Account: WALLET,
        Fee: '12',
        TakerPays: '17900000',
        TakerGets: { currency: 'PLX', issuer: 'rIssuer', value: '60126.2822354809' },
        date: 0,
      },
      meta: {
        TransactionResult: 'tesSUCCESS',
        AffectedNodes: [
          {
            ModifiedNode: {
              LedgerEntryType: 'AccountRoot',
              FinalFields: { Account: WALLET, Balance: '10017967290' },
              PreviousFields: { Balance: '10000000000' },
            },
          },
          {
            ModifiedNode: {
              LedgerEntryType: 'RippleState',
              FinalFields: {
                Balance: { currency: 'PLX', value: '0' },
                HighLimit: { issuer: 'rIssuer' },
                LowLimit: { issuer: WALLET },
              },
              PreviousFields: { Balance: { currency: 'PLX', value: '60126.2822354809' } },
            },
          },
        ],
      },
    }, WALLET);
    assert.equal(row.type, 'Sell');
    assert.equal(row.token, 'PLX');
    assert.equal(row.amount, 17.967302);
    assert.equal(row.tokenAmount, 60126.2822354809);
  });
});

describe('roundXrp', () => {
  it('removes spendable float noise', () => {
    assert.equal(roundXrp(2568.7235450000003), 2568.723545);
  });
});
