import { describe, it, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { rpc } from './rpc';
import { isXrplBusy } from '../xrplRpc';

const originalFetch = globalThis.fetch;

afterEach(() => {
  globalThis.fetch = originalFetch;
});

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
}

describe('XRPL RPC rate-limit retry', () => {
  it('detects tooBusy, slowDown, and units-quota errors', () => {
    assert.equal(isXrplBusy('tooBusy'), true);
    assert.equal(isXrplBusy({ error: 'slowDown' }), true);
    assert.equal(isXrplBusy('rate limit: units quota (2000 per 10s) exhausted'), true);
    assert.equal(isXrplBusy('actNotFound'), false);
  });

  it('retries a tooBusy book_offers call on the fallback server', async () => {
    const calls: string[] = [];
    globalThis.fetch = (async (input: RequestInfo | URL) => {
      const url = String(input);
      calls.push(url);
      if (url.includes('xrplcluster.com')) {
        return json({ result: { status: 'error', error: 'tooBusy', error_message: 'rate limit: units quota (2000 per 10s) exhausted' } });
      }
      return json({ result: { status: 'success', offers: [] } });
    }) as typeof fetch;

    const result = await rpc('book_offers', { limit: 1 }, { retries: 0 });
    assert.equal(result.status, 'success');
    assert.deepEqual(result.offers, []);
    assert.equal(calls.length, 2);
    assert.ok(calls[0].includes('xrplcluster.com'));
    assert.ok(calls[1].includes('s1.ripple.com'));
  });

  it('retries after both servers are busy, then succeeds', async () => {
    let n = 0;
    globalThis.fetch = (async () => {
      n += 1;
      if (n <= 2) {
        return json({ result: { status: 'error', error: 'slowDown', error_message: 'slowDown' } });
      }
      return json({ result: { status: 'success', offers: [{ TakerGets: '1' }] } });
    }) as typeof fetch;

    const result = await rpc('book_offers', { limit: 1 }, { retries: 1 });
    assert.equal(result.status, 'success');
    assert.ok(n >= 3);
  });
});
