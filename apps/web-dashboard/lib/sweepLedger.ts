import { TRADING_WALLET } from '@/lib/signer/rules';
import { xrplRpc, isXrplBusy } from '@/lib/xrplRpc';

export const PROCEEDS_WALLET = 'rDBKBf4sZ1gfkZ82jzKHzjVhssnEcNcesw';

export type LastSweep = {
  amount: number;
  hash: string | null;
  at: string | null;
  day: string | null;
};

export type SweepLedgerSnapshot = {
  proceedsBalance: number | null;
  sweptTotal: number;
  lastSweep: LastSweep | null;
  stale: boolean;
  error?: string;
};

type CacheEntry = { at: number; value: SweepLedgerSnapshot };

const CACHE_TTL_MS = 30_000;
let cache: CacheEntry | null = null;
let inflight: Promise<SweepLedgerSnapshot> | null = null;

function nyDay(iso: string | null): string | null {
  if (!iso) return null;
  return new Date(iso).toLocaleDateString('en-CA', { timeZone: 'America/New_York' });
}

function txTimeIso(tx: Record<string, unknown>): string | null {
  const date = Number(tx.date || 0);
  return date ? new Date((date + 946684800) * 1000).toISOString() : null;
}

function paymentDrops(tx: Record<string, unknown>, meta: Record<string, unknown>): number | null {
  const delivered = meta.delivered_amount;
  const amount = delivered ?? tx.Amount ?? tx.DeliverMax;
  if (typeof amount === 'string' && /^\d+$/.test(amount)) return Number(amount);
  if (typeof amount === 'number' && Number.isFinite(amount)) return amount;
  return null;
}

async function proceedsBalance(): Promise<number | null> {
  const info = await xrplRpc('account_info', { account: PROCEEDS_WALLET, ledger_index: 'validated' });
  const data = info.account_data as { Balance?: string } | undefined;
  if (!data?.Balance) return null;
  return Number(data.Balance) / 1e6;
}

async function scanSweeps(): Promise<{ sweptTotal: number; lastSweep: LastSweep | null }> {
  let marker: unknown;
  let total = 0;
  let lastSweep: LastSweep | null = null;

  for (let page = 0; page < 10; page++) {
    const params: Record<string, unknown> = {
      account: PROCEEDS_WALLET,
      ledger_index_min: -1,
      ledger_index_max: -1,
      limit: 200,
    };
    if (marker) params.marker = marker;
    const result = await xrplRpc('account_tx', params);
    const rows = (result.transactions as Record<string, unknown>[]) || [];
    for (const row of rows) {
      const tx = ((row.tx || row.tx_json || {}) as Record<string, unknown>);
      const meta = ((row.meta || {}) as Record<string, unknown>);
      if (tx.TransactionType !== 'Payment' || meta.TransactionResult !== 'tesSUCCESS') continue;
      if (tx.Account !== TRADING_WALLET || tx.Destination !== PROCEEDS_WALLET) continue;
      const drops = paymentDrops(tx, meta);
      if (drops == null) continue;
      const amount = Math.round((drops / 1e6) * 1e6) / 1e6;
      total += amount;
      const at = txTimeIso(tx);
      if (!lastSweep || (at && lastSweep.at && at > lastSweep.at) || (at && !lastSweep.at)) {
        lastSweep = {
          amount,
          hash: String(row.hash || tx.hash || '') || null,
          at,
          day: nyDay(at),
        };
      }
    }
    marker = result.marker;
    if (!marker) break;
  }

  return { sweptTotal: Math.round(total * 1e6) / 1e6, lastSweep };
}

async function fetchSnapshot(): Promise<SweepLedgerSnapshot> {
  const [balance, sweeps] = await Promise.all([proceedsBalance(), scanSweeps()]);
  return {
    proceedsBalance: balance,
    sweptTotal: sweeps.sweptTotal,
    lastSweep: sweeps.lastSweep,
    stale: false,
  };
}

export function resetSweepLedgerCacheForTests() {
  cache = null;
  inflight = null;
}

export async function loadSweepLedgerSnapshot(options?: { force?: boolean }): Promise<SweepLedgerSnapshot> {
  const now = Date.now();
  if (!options?.force && cache && now - cache.at < CACHE_TTL_MS) {
    return cache.value;
  }
  if (inflight) return inflight;

  inflight = (async () => {
    try {
      const value = await fetchSnapshot();
      cache = { at: Date.now(), value };
      return value;
    } catch (e) {
      const message = e instanceof Error ? e.message : String(e);
      if (cache) {
        return { ...cache.value, stale: true, error: message };
      }
      return {
        proceedsBalance: null,
        sweptTotal: 0,
        lastSweep: null,
        stale: true,
        error: isXrplBusy(message) ? 'XRPL is busy; sweep ledger snapshot unavailable' : message,
      };
    } finally {
      inflight = null;
    }
  })();

  return inflight;
}
