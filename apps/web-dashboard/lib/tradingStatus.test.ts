import { describe, it, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { resetTradingMemoryForTests, setTrading } from './tradingStore';
import { resetSweepLedgerCacheForTests } from './sweepLedger';
import { enrichTradingStatus } from './tradingStatus';

describe('enrichTradingStatus', () => {
  beforeEach(() => {
    resetTradingMemoryForTests();
    resetSweepLedgerCacheForTests();
  });

  it('rewrites the hardcoded +20 note and clamps negative progress to 0', async () => {
    await setTrading('preferences', { goalXrp: 100, sweepPct: 0, floorXrp: 100 });
    const originalFetch = globalThis.fetch;
    globalThis.fetch = (async () => new Response(JSON.stringify({ result: { status: 'error', error: 'tooBusy' } }), { status: 200 })) as typeof fetch;
    try {
      const enriched = await enrichTradingStatus({
        netPnl: -12.5,
        netPnlAfterFees: -12.5,
        goal: { target_xrp: 20, net_trading_pnl_xrp: -12.5 },
        last_sweep: {
          amount: 201.03,
          at: '2026-12-16T19:02:10.000Z',
          note: 'excluded from +20 goal',
        },
        goal_progress: { progress_pct: 0 },
      });
      const last = enriched.last_sweep as Record<string, unknown>;
      assert.equal(last.note, 'excluded from +100 goal');
      assert.equal((enriched.goal as Record<string, unknown>).target_xrp, 100);
      const progress = enriched.goal_progress as Record<string, unknown>;
      assert.equal(progress.progress_pct, 0);
      assert.equal(progress.clamped_to_zero, true);
      assert.ok(Number(progress.progress_pct_raw) < 0);
    } finally {
      globalThis.fetch = originalFetch;
    }
  });
});
