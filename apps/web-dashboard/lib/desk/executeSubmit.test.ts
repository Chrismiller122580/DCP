import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { Wallet } from 'xrpl';
import { generateEnvelope } from '../signer/key';
import { resetTradingMemoryForTests, getTrading } from '../tradingStore';
import { submitExecuteTx } from './executeSubmit';
import { TRADING_WALLET } from '../signer/rules';

const originalFetch = globalThis.fetch;

function json(body: unknown) {
  return new Response(JSON.stringify(body), { status: 200, headers: { 'Content-Type': 'application/json' } });
}

describe('execute submit rate-limit recovery', () => {
  beforeEach(() => {
    process.env.DATABASE_URL = process.env.DATABASE_URL || 'postgresql://postgres:postgres@localhost:5432/dcp?schema=public';
    process.env.SIGNER_KEK = 'test-signer-kek-value';
    resetTradingMemoryForTests();
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
  });

  it('looks up the tx hash after a quota error and returns the validated result', async () => {
    await generateEnvelope();
    const envelope = await getTrading('key_envelope', null);
    assert.ok(envelope);

    let submitCalls = 0;
    let txLookups = 0;
    globalThis.fetch = (async (_input: RequestInfo | URL, init?: RequestInit) => {
      const payload = JSON.parse(String(init?.body || '{}')) as { method?: string; params?: Array<Record<string, unknown>> };
      const method = payload.method;
      if (method === 'account_info') {
        return json({
          result: {
            status: 'success',
            ledger_index: 90,
            account_data: { Balance: '5000000000', OwnerCount: 1, Sequence: 12, Flags: 0 },
          },
        });
      }
      if (method === 'ledger_current') return json({ result: { status: 'success', ledger_current_index: 100 } });
      if (method === 'fee') return json({ result: { status: 'success', drops: { open_ledger_fee: '12', base_fee: '10' } } });
      if (method === 'submit') {
        submitCalls += 1;
        return json({ result: { status: 'error', error: 'tooBusy', error_message: 'rate limit: units quota (2000 per 10s) exhausted' } });
      }
      if (method === 'tx') {
        txLookups += 1;
        return json({
          result: {
            status: 'success',
            validated: true,
            hash: payload.params?.[0]?.transaction,
            meta: { TransactionResult: 'tesSUCCESS' },
          },
        });
      }
      return json({ result: { status: 'error', error: 'unknownCmd' } });
    }) as typeof fetch;

    const wallet = Wallet.generate();
    const result = await submitExecuteTx({
      TransactionType: 'OfferCreate',
      Account: TRADING_WALLET,
      TakerGets: '25000000',
      TakerPays: { currency: 'XAH', issuer: wallet.address, value: '1000' },
    }, envelope);

    assert.equal(result.ok, true);
    assert.equal(result.result, 'tesSUCCESS');
    assert.ok(result.hash);
    assert.equal(submitCalls, 1);
    assert.ok(txLookups >= 1);
  });
});
