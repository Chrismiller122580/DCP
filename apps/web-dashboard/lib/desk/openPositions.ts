import { decodeCurrency } from './currency';

/** Positions below this XRP mark, with no cost basis, are leftover dust rather than an open trade. */
export const DUST_XRP = 0.01;

export type DeskPosition = {
  id?: unknown;
  position_id?: unknown;
  positionId?: unknown;
  token?: unknown;
  currency?: unknown;
  issuer?: unknown;
  amount?: unknown;
  qty?: unknown;
  valueXrp?: unknown;
  value_xrp?: unknown;
  cost_basis_xrp?: unknown;
  cost_basis_remaining_xrp?: unknown;
  costBasisXrp?: unknown;
  status?: unknown;
};

export type SellAction = 'sell' | 'sell_now';

export type SellRequest = {
  action: SellAction;
  value: string;
  extra: {
    token: string;
    currency: string;
    issuer?: string;
    side: 'sell';
    positionKey: string;
  };
};

function finiteNumber(value: unknown): number | null {
  if (value == null || value === '') return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

function text(value: unknown): string {
  return value == null ? '' : String(value).trim();
}

/** Token symbol for a card. Never falls back to another position in the book. */
export function positionToken(position: DeskPosition | null | undefined): string {
  if (!position) return '';
  const token = text(position.token);
  if (token) return token;
  const currency = text(position.currency);
  if (!currency) return '';
  return decodeCurrency(currency) || currency;
}

/** Stable per-position key: id, otherwise currency + issuer + token. */
export function positionKey(position: DeskPosition | null | undefined): string {
  if (!position) return '';
  const id = text(position.id ?? position.position_id ?? position.positionId);
  if (id) return `id:${id}`;
  const token = positionToken(position).toUpperCase();
  const currency = (text(position.currency) || token).toUpperCase();
  const issuer = text(position.issuer);
  return `${currency}|${issuer}|${token}`;
}

export function positionCostXrp(position: DeskPosition | null | undefined): number {
  if (!position) return 0;
  return finiteNumber(
    position.cost_basis_remaining_xrp ?? position.cost_basis_xrp ?? position.costBasisXrp,
  ) ?? 0;
}

export function positionValueXrp(position: DeskPosition | null | undefined): number | null {
  if (!position) return null;
  return finiteNumber(position.valueXrp ?? position.value_xrp);
}

export function positionAmount(position: DeskPosition | null | undefined): number {
  if (!position) return 0;
  return Math.abs(finiteNumber(position.amount ?? position.qty) ?? 0);
}

/**
 * Dust / leftover trust-line crumbs: no cost basis, and either the XRP mark is
 * under 0.01 or the token balance is effectively empty.
 */
export function isDustPosition(position: DeskPosition | null | undefined): boolean {
  if (!position) return true;
  if (positionCostXrp(position) > 0) return false;
  const value = positionValueXrp(position);
  if (value != null && value >= DUST_XRP) return false;
  if (value != null && value < DUST_XRP) return true;
  return positionAmount(position) <= 0;
}

/** OPEN cards and Sell controls: real trades only. */
export function isOpenTradePosition(position: DeskPosition | null | undefined): boolean {
  if (!position) return false;
  if (String(position.status || '').toLowerCase() === 'closed') return false;
  const openish = String(position.status || '').toLowerCase() === 'open' || positionAmount(position) > 0;
  if (!openish) return false;
  if (!positionToken(position)) return false;
  return !isDustPosition(position);
}

export function openTradePositions<T extends DeskPosition>(positions: T[] | null | undefined): T[] {
  if (!Array.isArray(positions)) return [];
  return positions.filter((row) => isOpenTradePosition(row));
}

/** Build the panel sell payload from this card alone. */
export function sellRequestFor(position: DeskPosition | null | undefined, action: SellAction = 'sell'): SellRequest | null {
  const token = positionToken(position);
  if (!token || !position) return null;
  const issuer = text(position.issuer);
  return {
    action,
    value: token,
    extra: {
      token,
      currency: text(position.currency) || token,
      issuer: issuer || undefined,
      side: 'sell',
      positionKey: positionKey(position),
    },
  };
}

export function isSellPending(pending: Record<string, boolean> | null | undefined, position: DeskPosition | null | undefined): boolean {
  if (!pending || !position) return false;
  const key = positionKey(position);
  return Boolean(key && pending[key]);
}
