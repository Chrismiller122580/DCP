import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  canonicalCurrency,
  currenciesMatch,
  decodeCurrency,
  hasTrustLine,
  indexTrustLines,
} from './currency';

const ARMY_HEX = '41524D5900000000000000000000000000000000';
const DROP_HEX = '44524F5000000000000000000000000000000000';
const FUZZY_HEX = '46555A5A59000000000000000000000000000000';
const PHNIX_HEX = '50484E4958000000000000000000000000000000';
const BCHAMP_HEX = '424348414D500000000000000000000000000000';

const LIVE_LINES = [
  { currency: 'BTC', account: 'rvYAfWj5gh67oV6fW32ZzP3Aw4Eubs59B', balance: '0', limit: '100000000' },
  { currency: 'XAH', account: 'rswh1fvyLqHizBS2awu1vs6QcmwTBd9qiv', balance: '0', limit: '1000000000' },
  { currency: 'EVR', account: 'ra9g3LAJm9xJu8Awe7oWzR6VXFB1mpFtSe', balance: '0', limit: '1000000000' },
  { currency: ARMY_HEX, account: 'rGG3wQ4kUzd7Jnmk1n5NWPZjjut62kCBfC', balance: '0', limit: '588534460' },
  { currency: DROP_HEX, account: 'rszenFJoDdiGjyezQc8pME9KWDQH43Tswh', balance: '158.024691', limit: '1000000000' },
  { currency: FUZZY_HEX, account: 'rhCAT4hRdi2Y9puNdkpMzxrdKa5wkppR62', balance: '6883140.07455', limit: '3208393949170000e-4' },
  { currency: PHNIX_HEX, account: 'rDFXbW2ZZCG5WgPtqwNiA2xZokLMm9ivmN', balance: '0', limit: '5876711311950000e-4' },
  { currency: BCHAMP_HEX, account: 'rhYhn7s6z4HAfuJm7ehuSE7wxepRoUPwpi', balance: '0', limit: '1000000000' },
];

describe('decodeCurrency', () => {
  it('keeps 3-char standard codes', () => {
    assert.equal(decodeCurrency('BTC'), 'BTC');
    assert.equal(decodeCurrency('XAH'), 'XAH');
    assert.equal(decodeCurrency('USD'), 'USD');
    assert.equal(decodeCurrency('EVR'), 'EVR');
  });

  it('decodes 40-char hex tickers including ARMY, DROP, FUZZY, and PHNIX', () => {
    assert.equal(decodeCurrency(ARMY_HEX), 'ARMY');
    assert.equal(decodeCurrency(DROP_HEX), 'DROP');
    assert.equal(decodeCurrency(FUZZY_HEX), 'FUZZY');
    assert.equal(decodeCurrency(PHNIX_HEX), 'PHNIX');
    assert.equal(decodeCurrency(BCHAMP_HEX), 'BCHAMP');
    assert.equal(decodeCurrency(DROP_HEX.toLowerCase()), 'DROP');
  });

  it('does not strip a trailing hex zero that belongs to the ticker', () => {
    // P is 0x50, so a naive /0+$/ strip turns DROP into DRO and BCHAMP into BCHAM.
    assert.equal(decodeCurrency(DROP_HEX), 'DROP');
    assert.notEqual(decodeCurrency(DROP_HEX), 'DRO');
    assert.equal(decodeCurrency(BCHAMP_HEX), 'BCHAMP');
    assert.notEqual(decodeCurrency(BCHAMP_HEX), 'BCHAM');
  });

  it('leaves already decoded ASCII tickers unchanged', () => {
    assert.equal(decodeCurrency('ARMY'), 'ARMY');
    assert.equal(decodeCurrency('DROP'), 'DROP');
    assert.equal(decodeCurrency('FUZZY'), 'FUZZY');
    assert.equal(decodeCurrency('PHNIX'), 'PHNIX');
    assert.equal(decodeCurrency('XRdoge'), 'XRdoge');
  });
});

describe('canonicalCurrency', () => {
  it('round-trips 3-char and hex forms', () => {
    assert.equal(canonicalCurrency('btc'), 'BTC');
    assert.equal(canonicalCurrency('FUZZY'), FUZZY_HEX);
    assert.equal(canonicalCurrency(FUZZY_HEX.toLowerCase()), FUZZY_HEX);
    assert.equal(canonicalCurrency('DROP'), DROP_HEX);
  });
});

describe('trust line detection', () => {
  const index = indexTrustLines(LIVE_LINES);

  it('recognizes already opened 3-char lines with zero balance', () => {
    assert.equal(hasTrustLine(index, 'BTC'), true);
    assert.equal(hasTrustLine(index, 'XAH', 'rswh1fvyLqHizBS2awu1vs6QcmwTBd9qiv'), true);
    assert.equal(hasTrustLine(index, 'EVR'), true);
  });

  it('recognizes already opened hex lines for ARMY, DROP, FUZZY, and PHNIX', () => {
    assert.equal(hasTrustLine(index, 'ARMY'), true);
    assert.equal(hasTrustLine(index, 'DROP'), true);
    assert.equal(hasTrustLine(index, 'FUZZY'), true);
    assert.equal(hasTrustLine(index, 'PHNIX'), true);
    assert.equal(hasTrustLine(index, ARMY_HEX), true);
    assert.equal(hasTrustLine(index, DROP_HEX), true);
    assert.equal(hasTrustLine(index, FUZZY_HEX), true);
    assert.equal(hasTrustLine(index, PHNIX_HEX), true);
  });

  it('matches issuer when one is provided and rejects a different issuer', () => {
    assert.equal(hasTrustLine(index, 'ARMY', 'rGG3wQ4kUzd7Jnmk1n5NWPZjjut62kCBfC'), true);
    assert.equal(hasTrustLine(index, ARMY_HEX, 'rGG3wQ4kUzd7Jnmk1n5NWPZjjut62kCBfC'), true);
    assert.equal(hasTrustLine(index, 'ARMY', 'r319FqohpKLwjtcV2mosyC5sy125fDk4uH'), false);
    assert.equal(hasTrustLine(index, 'FUZZY', 'rhCAT4hRdi2Y9puNdkpMzxrdKa5wkppR62'), true);
    assert.equal(hasTrustLine(index, 'PHNIX', 'rDFXbW2ZZCG5WgPtqwNiA2xZokLMm9ivmN'), true);
    assert.equal(hasTrustLine(index, 'DROP', 'rszenFJoDdiGjyezQc8pME9KWDQH43Tswh'), true);
  });

  it('treats zero-balance and non-zero-balance lines as open', () => {
    assert.equal(hasTrustLine(index, 'ARMY'), true); // balance 0
    assert.equal(hasTrustLine(index, 'PHNIX'), true); // balance 0
    assert.equal(hasTrustLine(index, 'DROP'), true); // balance > 0
    assert.equal(hasTrustLine(index, 'FUZZY'), true); // balance > 0
  });

  it('does not invent a line that is not on the wallet', () => {
    assert.equal(hasTrustLine(index, 'SOLO'), false);
    assert.equal(hasTrustLine(index, 'CSC'), false);
  });

  it('matches mixed encodings of the same currency', () => {
    assert.equal(currenciesMatch('FUZZY', FUZZY_HEX), true);
    assert.equal(currenciesMatch('drop', DROP_HEX), true);
    assert.equal(currenciesMatch('BTC', 'btc'), true);
    assert.equal(currenciesMatch('ARMY', 'PHNIX'), false);
  });
});
