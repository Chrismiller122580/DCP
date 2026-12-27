import { decodeCurrency } from './currency';
import { executableBidAsk, simSell } from './market';
import type { Market } from './types';

/** Non-XRP balances confirmed under this live XRP value are residual dust, not an open hold. */
export const EXECUTE_HELD_DUST_XRP = 0.1;

export type ExecuteHeldRow = {
  token?: unknown;
  currency?: unknown;
  issuer?: unknown;
  amount?: unknown;
  qty?: unknown;
  status?: unknown;
};

export type ExecuteHeldLine = {
  currency?: unknown;
  account?: unknown;
  issuer?: unknown;
  balance?: unknown;
  amount?: unknown;
};

function finiteNumber(value: unknown): number | null {
  if (value == null || value === '') return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

function text(value: unknown): string {
  return value == null ? '' : String(value).trim();
}

/** Token quantity on a stored desk position. */
export function executeHeldAmount(row: ExecuteHeldRow | null | undefined): number {
  if (!row) return 0;
  return Math.abs(finiteNumber(row.amount ?? row.qty) ?? 0);
}

export function executeHeldTokenName(row: ExecuteHeldRow | null | undefined): string {
  if (!row) return '';
  const token = text(row.token);
  if (token) return token.toUpperCase();
  const currency = text(row.currency);
  if (!currency) return '';
  return (decodeCurrency(currency) || currency).toUpperCase();
}

function namesMatch(left: string, right: string): boolean {
  if (!left || !right) return false;
  if (left.toUpperCase() === right.toUpperCase()) return true;
  return decodeCurrency(left).toUpperCase() === decodeCurrency(right).toUpperCase();
}

/** Live XRP mark for a token bag. Null means the balance could not be valued. */
export function liveHoldingValueXrp(amount: number, market: Market | null | undefined): number | null {
  if (!(amount > 0)) return 0;
  if (!market) return null;
  try {
    const sold = simSell(amount, market);
    if (sold > 0 && Number.isFinite(sold)) return sold;
  } catch {
    /* fall through to book / spot */
  }
  const book = executableBidAsk(market);
  if (book && book.bid > 0) return amount * book.bid;
  if (market.spot > 0) return amount * market.spot;
  return null;
}

/** True only when a live XRP value is present and strictly under 0.1. */
export function isConfirmedDustValue(valueXrp: number | null | undefined): boolean {
  return valueXrp != null && Number.isFinite(valueXrp) && valueXrp < EXECUTE_HELD_DUST_XRP;
}

/**
 * A non-zero bag counts as held unless its live XRP value is confirmed dust.
 * Unvalued non-zero balances stay held.
 */
export function countsAsHeldBalance(amount: number, liveValueXrp: number | null | undefined): boolean {
  if (!(amount > 0)) return false;
  return !isConfirmedDustValue(liveValueXrp);
}

export function findStoredHeldRow(positions: ExecuteHeldRow[] | null | undefined, token: string): ExecuteHeldRow | null {
  if (!Array.isArray(positions) || !token) return null;
  const name = token.toUpperCase();
  return positions.find((row) => executeHeldTokenName(row) === name && executeHeldAmount(row) > 0 && String(row?.status || '').toLowerCase() !== 'closed') || null;
}

export function walletLineAmount(
  lines: ExecuteHeldLine[] | null | undefined,
  currency: string,
  issuer: string,
): number {
  if (!Array.isArray(lines) || !currency) return 0;
  let qty = 0;
  for (const line of lines) {
    const lineCurrency = text(line.currency);
    const lineIssuer = text(line.account ?? line.issuer);
    if (!namesMatch(lineCurrency, currency)) continue;
    if (issuer && lineIssuer && lineIssuer !== issuer) continue;
    qty = Math.max(qty, Math.abs(finiteNumber(line.balance ?? line.amount) ?? 0));
  }
  return qty;
}

/** Combined stored + wallet quantity used by /execute ALREADY_HELD. */
export function heldAmountForBuy(opts: {
  stored?: ExecuteHeldRow | null;
  walletAmount?: number;
}): number {
  return Math.max(executeHeldAmount(opts.stored), Math.abs(Number(opts.walletAmount) || 0));
}

export function alreadyHeldForExecute(opts: {
  amount: number;
  liveValueXrp: number | null | undefined;
}): boolean {
  return countsAsHeldBalance(opts.amount, opts.liveValueXrp);
}

export function countedHeldPositions<T extends ExecuteHeldRow>(
  positions: T[] | null | undefined,
  valueOf: (row: T) => number | null | undefined,
): T[] {
  if (!Array.isArray(positions)) return [];
  return positions.filter((row) => {
    if (String(row?.status || '').toLowerCase() === 'closed') return false;
    return countsAsHeldBalance(executeHeldAmount(row), valueOf(row));
  });
}
