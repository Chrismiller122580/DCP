import { TRADING_WALLET } from './rules';
import { bookFromOffers } from './market';
import type { Market } from './types';
import { fetchAccountLines } from '@/lib/trustLines';
import { isXrplBusy } from '@/lib/xrplRpc';

export const XRPL_RPCS = ['https://xrplcluster.com', 'https://s1.ripple.com:51234'] as const;

const RPC_RETRIES = 2;

function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function resultLooksBusy(result: Record<string, unknown> | null, raw: unknown): boolean {
  if (!result) return isXrplBusy(raw);
  if (result.status === 'error' && isXrplBusy(result.error || result.error_message || result)) return true;
  return isXrplBusy(result.error_message || result.error);
}

function rpcSucceeded(result: Record<string, unknown> | null | undefined): boolean {
  if (!result || result.status === 'error') return false;
  if (result.status === 'success') return true;
  return Boolean(
    result.account_data ||
      result.amm ||
      result.offers ||
      result.lines ||
      result.transactions ||
      result.ledger_index ||
      result.ledger_current_index ||
      result.hash ||
      result.engine_result ||
      result.drops ||
      result.info ||
      result.tx_json,
  );
}

export async function rpc(
  method: string,
  params: Record<string, unknown>,
  options?: { retries?: number; timeoutMs?: number },
): Promise<Record<string, unknown>> {
  const retries = options?.retries ?? RPC_RETRIES;
  const timeoutMs = options?.timeoutMs ?? 20000;
  let last: unknown;

  for (let attempt = 0; attempt <= retries; attempt++) {
    let retryable = false;
    for (const url of XRPL_RPCS) {
      try {
        const res = await fetch(url, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ method, params: [params] }),
          cache: 'no-store',
          signal: AbortSignal.timeout(timeoutMs),
        });
        const data = await res.json().catch(() => ({}));
        const result = (data?.result || data) as Record<string, unknown>;
        if (res.status === 429 || resultLooksBusy(result, data)) {
          last = result?.error_message || result?.error || data;
          retryable = true;
          continue;
        }
        if (rpcSucceeded(result)) return result;
        last = result || data;
      } catch (e) {
        last = e;
        retryable = true;
      }
    }
    if (!retryable || attempt >= retries) break;
    await sleep(200 * (attempt + 1) * (attempt + 1));
  }

  const err = new Error(`${method} failed: ${String(last).slice(0, 160)}`);
  (err as Error & { busy?: boolean }).busy = isXrplBusy(last);
  throw err;
}

export function isRpcBusyError(error: unknown): boolean {
  if (error && typeof error === 'object' && 'busy' in error && (error as { busy?: boolean }).busy) return true;
  return isXrplBusy(error instanceof Error ? error.message : error);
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
  return fetchAccountLines(TRADING_WALLET);
}

export async function validatedLedger(): Promise<number> {
  const result = await rpc('ledger', { ledger_index: 'validated' });
  return Number(result.ledger_index || 0);
}

export async function currentLedger(): Promise<number> {
  try {
    const result = await rpc('ledger_current', {});
    const index = Number(result.ledger_current_index || result.ledger_index || 0);
    if (index > 0) return index;
  } catch {
    /* fall through to validated */
  }
  return validatedLedger();
}

export async function openLedgerFeeDrops(): Promise<string> {
  try {
    const result = await rpc('fee', {});
    const drops = result.drops as { open_ledger_fee?: string; minimum_fee?: string; base_fee?: string } | undefined;
    const fee = drops?.open_ledger_fee || drops?.minimum_fee || drops?.base_fee;
    if (fee && /^[0-9]+$/.test(String(fee))) return String(fee);
  } catch {
    /* default fee */
  }
  return '12';
}

export async function lookupTx(hash: string): Promise<Record<string, unknown> | null> {
  try {
    return await rpc('tx', { transaction: hash, binary: false });
  } catch {
    return null;
  }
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
    ammInfo(currency, issuer).catch((error) => {
      if (isRpcBusyError(error)) throw error;
      const message = String(error instanceof Error ? error.message : error).toLowerCase();
      if (message.includes('actnotfound') || message.includes('no amm')) {
        return { X: 0, T: 0, fee: 0 };
      }
      throw error;
    }),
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
