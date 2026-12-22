import { TRADING_WALLET } from './rules';
import { bookFromOffers } from './market';
import type { Market } from './types';

const RPCS = ['https://xrplcluster.com', 'https://s1.ripple.com:51234'];

export async function rpc(method: string, params: Record<string, unknown>): Promise<Record<string, unknown>> {
  let last: unknown;
  for (const url of RPCS) {
    try {
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ method, params: [params] }),
        cache: 'no-store',
        signal: AbortSignal.timeout(20000),
      });
      const data = await res.json();
      const result = data?.result;
      if (result?.status === 'success' || result?.account_data || result?.amm || result?.offers || result?.lines || result?.transactions) {
        return result;
      }
      last = result || data;
    } catch (e) {
      last = e;
    }
  }
  throw new Error(`${method} failed: ${String(last).slice(0, 160)}`);
}

export async function accountInfo() {
  const result = await rpc('account_info', { account: TRADING_WALLET, ledger_index: 'validated' });
  const data = result.account_data as { Balance: string; OwnerCount: number; Sequence: number; Flags: number; RegularKey?: string };
  return {
    balance: Number(data.Balance) / 1e6,
    ownerCount: Number(data.OwnerCount || 0),
    sequence: Number(data.Sequence || 0),
    flags: Number(data.Flags || 0),
    regularKey: data.RegularKey || null,
    ledger: Number(result.ledger_index || 0),
  };
}

export async function accountLines() {
  const result = await rpc('account_lines', { account: TRADING_WALLET, ledger_index: 'validated', limit: 400 });
  return (result.lines as { currency: string; account: string; balance: string; limit: string }[]) || [];
}

export async function validatedLedger(): Promise<number> {
  const result = await rpc('ledger', { ledger_index: 'validated' });
  return Number(result.ledger_index || 0);
}

export async function ammInfo(currency: string, issuer: string, ledger: string | number = 'validated') {
  const result = await rpc('amm_info', {
    asset: { currency: 'XRP' },
    asset2: { currency, issuer },
    ledger_index: ledger,
  });
  const amm = result.amm as { amount: string; amount2: { value: string }; trading_fee: number };
  if (!amm) throw new Error('no AMM');
  return {
    X: Number(amm.amount) / 1e6,
    T: Number(amm.amount2.value),
    fee: Number(amm.trading_fee) / 1e5,
  };
}

export async function loadMarket(currency: string, issuer: string): Promise<Market> {
  const [amm, asks, bids] = await Promise.all([
    ammInfo(currency, issuer),
    rpc('book_offers', { taker_gets: { currency, issuer }, taker_pays: { currency: 'XRP' }, limit: 60, ledger_index: 'validated' }),
    rpc('book_offers', { taker_gets: { currency: 'XRP' }, taker_pays: { currency, issuer }, limit: 60, ledger_index: 'validated' }),
  ]);
  const book = bookFromOffers((asks.offers as unknown[]) || [], (bids.offers as unknown[]) || []);
  return { ...amm, spot: amm.T > 0 ? amm.X / amm.T : 0, ...book };
}

export async function ammSpotAt(currency: string, issuer: string, ledger: number): Promise<number | null> {
  try {
    const amm = await ammInfo(currency, issuer, ledger);
    return amm.T > 0 ? amm.X / amm.T : null;
  } catch {
    return null;
  }
}

export async function accountTx(limit = 200) {
  const result = await rpc('account_tx', {
    account: TRADING_WALLET,
    limit,
    ledger_index_min: -1,
    ledger_index_max: -1,
  });
  return (result.transactions as Record<string, unknown>[]) || [];
}

export async function fetchUniverseTokens(): Promise<Record<string, unknown>[]> {
  const res = await fetch('https://api.xrpl.to/api/tokens?limit=100&start=0&sortBy=tvl&sortType=desc', {
    headers: { 'user-agent': 'Mozilla/5.0', accept: 'application/json' },
    cache: 'no-store',
    signal: AbortSignal.timeout(25000),
  });
  const data = await res.json();
  return Array.isArray(data?.tokens) ? data.tokens : [];
}
