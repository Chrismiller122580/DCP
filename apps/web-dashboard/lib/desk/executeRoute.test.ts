import { describe, it, before, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { resetTradingMemoryForTests, setTrading } from '../tradingStore';
import { TRADING_WALLET } from '../signer/rules';

const ADMIN_KEY = 'test-admin-api-key-value';
const ISSUER = 'rXahIssuer111111111111111111111111';
const originalFetch = globalThis.fetch;

type BookMode = 'amm-only' | 'empty' | 'clob-worse';

function req(body: unknown) {
  return new Request('http://localhost/api/v1/trading/execute', {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-admin-key': ADMIN_KEY },
    body: JSON.stringify(body),
  });
}

function json(body: unknown) {
  return new Response(JSON.stringify(body), { status: 200, headers: { 'Content-Type': 'application/json' } });
}

function ammResult() {
  return {
    status: 'success',
    amm: {
      amount: String(100_000 * 1_000_000),
      amount2: { currency: 'XAH', issuer: ISSUER, value: '10000000' },
      trading_fee: 500,
    },
  };
}

function clobWorseOffers(params: { taker_gets?: { currency?: string }; taker_pays?: { currency?: string } }) {
  const wantsToken = params?.taker_gets?.currency && params.taker_gets.currency !== 'XRP';
  if (wantsToken) {
    return [{
      TakerPays: String(Math.round(0.0108 * 1_000_000)),
      TakerGets: { currency: 'XAH', issuer: ISSUER, value: '1' },
    }];
  }
  return [{
    TakerGets: String(Math.round(0.0090 * 1_000_000)),
    TakerPays: { currency: 'XAH', issuer: ISSUER, value: '1' },
  }];
}

function mockXrpl(mode: BookMode) {
  globalThis.fetch = (async (_input: RequestInfo | URL, init?: RequestInit) => {
    const payload = JSON.parse(String(init?.body || '{}')) as { method?: string; params?: Array<Record<string, unknown>> };
    const method = payload.method;
    const params = payload.params?.[0] || {};
    if (method === 'amm_info') {
      if (mode === 'empty') return json({ result: { status: 'error', error: 'actNotFound' } });
      return json({ result: ammResult() });
    }
    if (method === 'book_offers') {
      if (mode === 'clob-worse') return json({ result: { status: 'success', offers: clobWorseOffers(params as { taker_gets?: { currency?: string } }) } });
      return json({ result: { status: 'success', offers: [] } });
    }
    if (method === 'account_lines') return json({ result: { status: 'success', lines: [] } });
    if (method === 'account_info') {
      return json({
        result: {
          status: 'success',
          ledger_index: 100,
          account_data: { Balance: '5000000000', OwnerCount: 1, Sequence: 10, Flags: 0 },
        },
      });
    }
    return json({ result: { status: 'error', error: 'unknownCmd' } });
  }) as typeof fetch;
}

async function seedBuyState() {
  await setTrading('signer', { signingEnabled: true, keyAuthorized: true, mode: 'auto' });
  await setTrading('trade-switches', { bot: true, app: false });
  await setTrading('status', { as_of: new Date().toISOString() });
  await setTrading('buy-limits', { maxSpreadPct: 2, min24hMove: 2.5, minVolumePace: 1, maxHoldings: 4 });
  await setTrading('scan-reasons', [{ token: 'XAH', reason: 'passes: +4.0% 24h, vol pace 1.20x', move24h: 4, volumePace: 1.2 }]);
  await setTrading('positions', []);
  await setTrading('dismissed-prospects', []);
}

describe('POST /execute AMM price checks', () => {
  let executePost: (request: Request) => Promise<Response>;

  before(async () => {
    process.env.DATABASE_URL = process.env.DATABASE_URL || 'postgresql://postgres:postgres@localhost:5432/dcp?schema=public';
    process.env.ADMIN_API_KEY = ADMIN_KEY;
    process.env.ADMIN_SESSION_SECRET = 'test-session-secret';
    executePost = (await import('../../app/api/v1/trading/execute/route')).POST;
  });

  beforeEach(async () => {
    process.env.ADMIN_API_KEY = ADMIN_KEY;
    resetTradingMemoryForTests();
    await seedBuyState();
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
  });

  it('does not reject an AMM-only XAH buy with NO_ASK', async () => {
    mockXrpl('amm-only');
    const ask = 0.01 / (1 - 0.005);
    const tokens = 84 / ask;
    const res = await executePost(req({
      kind: 'entry',
      source: 'panel_buy',
      token: 'XAH',
      tx: {
        TransactionType: 'OfferCreate',
        Account: TRADING_WALLET,
        TakerGets: '84000000',
        TakerPays: { currency: 'XAH', issuer: ISSUER, value: String(tokens) },
      },
    }));
    const body = await res.json();
    assert.notEqual(body.code, 'NO_ASK');
    assert.notEqual(body.code, 'OVERPAY');
    assert.notEqual(body.code, 'RULES_FAILED');
    assert.equal(res.status, 409);
    assert.equal(body.code, 'KEY_NOT_AUTHORIZED');
  });

  it('does not reject an AMM-only PHNIX sell with NO_BID', async () => {
    mockXrpl('amm-only');
    await setTrading('positions', [{ token: 'XAH', amount: 10000, cost_basis_xrp: 90, status: 'open' }]);
    const bid = 0.01 * (1 - 0.005);
    const tokens = 10000;
    const xrp = bid * tokens;
    const res = await executePost(req({
      kind: 'exit',
      source: 'panel_sell',
      token: 'XAH',
      tx: {
        TransactionType: 'OfferCreate',
        Account: TRADING_WALLET,
        TakerPays: String(Math.round(xrp * 1_000_000)),
        TakerGets: { currency: 'XAH', issuer: ISSUER, value: String(tokens) },
      },
    }));
    const body = await res.json();
    assert.notEqual(body.code, 'NO_BID');
    assert.notEqual(body.code, 'PRICE_ABOVE_BOOK');
    assert.equal(res.status, 409);
    assert.equal(body.code, 'KEY_NOT_AUTHORIZED');
  });

  it('returns NO_ASK when both CLOB and AMM have no buy liquidity', async () => {
    mockXrpl('empty');
    const res = await executePost(req({
      kind: 'entry',
      source: 'panel_buy',
      token: 'XAH',
      tx: {
        TransactionType: 'OfferCreate',
        Account: TRADING_WALLET,
        TakerGets: '84000000',
        TakerPays: { currency: 'XAH', issuer: ISSUER, value: '8400' },
      },
    }));
    const body = await res.json();
    assert.equal(res.status, 400);
    assert.ok(body.code === 'NO_ASK' || body.code === 'RULES_FAILED');
    if (body.code === 'RULES_FAILED') {
      assert.ok(Array.isArray(body.fails) && body.fails.includes('no book'));
    }
  });

  it('returns NO_BID when both CLOB and AMM have no sell liquidity', async () => {
    mockXrpl('empty');
    const res = await executePost(req({
      kind: 'exit',
      source: 'panel_sell',
      token: 'XAH',
      tx: {
        TransactionType: 'OfferCreate',
        Account: TRADING_WALLET,
        TakerPays: '25000000',
        TakerGets: { currency: 'XAH', issuer: ISSUER, value: '1000' },
      },
    }));
    const body = await res.json();
    assert.equal(res.status, 400);
    assert.equal(body.code, 'NO_BID');
    assert.equal(body.bid, null);
  });

  it('does not PRICE_ABOVE_BOOK a sell when the CLOB bid is worse than the AMM', async () => {
    mockXrpl('clob-worse');
    await setTrading('positions', [{ token: 'XAH', amount: 5000, cost_basis_xrp: 40, status: 'open' }]);
    const ammBid = 0.01 * (1 - 0.005);
    const tokens = 5000;
    const limit = ammBid * 0.999;
    const res = await executePost(req({
      kind: 'exit',
      source: 'panel_sell',
      token: 'XAH',
      exitReason: 'take_profit',
      tx: {
        TransactionType: 'OfferCreate',
        Account: TRADING_WALLET,
        TakerPays: String(Math.round(limit * tokens * 1_000_000)),
        TakerGets: { currency: 'XAH', issuer: ISSUER, value: String(tokens) },
      },
    }));
    const body = await res.json();
    assert.notEqual(body.code, 'PRICE_ABOVE_BOOK');
    assert.notEqual(body.code, 'NO_BID');
    assert.equal(body.code, 'KEY_NOT_AUTHORIZED');
  });
});
