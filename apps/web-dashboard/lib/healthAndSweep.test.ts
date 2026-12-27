import { describe, it, before, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { resetTradingMemoryForTests, setTrading } from './tradingStore';
import { resetSweepLedgerCacheForTests } from './sweepLedger';

const ADMIN_KEY = 'test-admin-api-key-value';

function req(path: string, headers: Record<string, string> = {}) {
  return new Request('http://localhost' + path, { headers });
}

describe('health routes', () => {
  it('returns ok from /api/health and /api/v1/health', async () => {
    const health = await import('../app/api/health/route');
    const v1 = await import('../app/api/v1/health/route');
    for (const handler of [health.GET, v1.GET]) {
      const res = await handler();
      assert.equal(res.status, 200);
      const body = await res.json();
      assert.equal(body.ok, true);
      assert.equal(typeof body.timestamp, 'string');
    }
  });
});

describe('GET /api/v1/trading/sweep', () => {
  let sweepGet: (request: Request) => Promise<Response>;

  before(async () => {
    process.env.DATABASE_URL = process.env.DATABASE_URL || 'postgresql://postgres:postgres@localhost:5432/dcp?schema=public';
    sweepGet = (await import('../app/api/v1/trading/sweep/route')).GET;
  });

  beforeEach(() => {
    process.env.ADMIN_API_KEY = ADMIN_KEY;
    resetTradingMemoryForTests();
    resetSweepLedgerCacheForTests();
  });

  it('returns preference pct/floor and does not 500 when XRPL is tooBusy', async () => {
    await setTrading('sweep', { pct: 5, floor: 3000, time: '14:00', lastDay: null });
    await setTrading('preferences', { sweepPct: 0, floorXrp: 100, goalXrp: 100 });
    const originalFetch = globalThis.fetch;
    globalThis.fetch = (async () => new Response(JSON.stringify({
      result: { status: 'error', error: 'tooBusy', error_message: 'rate limit: units quota (2000 per 10s) exhausted' },
    }), { status: 200 })) as typeof fetch;
    try {
      const res = await sweepGet(req('/api/v1/trading/sweep', { 'x-admin-key': ADMIN_KEY }));
      assert.equal(res.status, 200);
      const body = await res.json();
      assert.equal(body.pct, 0);
      assert.equal(body.floor, 100);
      assert.equal(body.stale, true);
    } finally {
      globalThis.fetch = originalFetch;
    }
  });
});
