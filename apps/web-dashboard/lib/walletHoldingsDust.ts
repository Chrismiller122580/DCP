import { currencyKeys } from './currency';
import {
  isOpenTradePosition,
  openTradePositions,
  positionCostXrp,
  positionToken,
  positionValueXrp,
  type DeskPosition,
} from './desk/openPositions';

/** Wallet Holdings rows under this XRP mark collapse behind the dust toggle. */
export const WALLET_HOLDINGS_DUST_XRP = 0.1;
/** Dust totals under this mark are labeled `<0.01 XRP`. */
export const WALLET_HOLDINGS_DUST_LABEL_FLOOR_XRP = 0.01;

export type WalletHoldingRow = {
  token?: unknown;
  currency?: unknown;
  amount?: unknown;
  valueXrp?: unknown;
  value_xrp?: unknown;
  markXrp?: unknown;
};

function finiteNumber(value: unknown): number | null {
  if (value == null || value === '') return null;
  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (!trimmed) return null;
    const match = trimmed.replace(/,/g, '').match(/-?[0-9]*\.?[0-9]+(?:e[+-]?[0-9]+)?/i);
    if (!match) return null;
    const n = Number(match[0]);
    return Number.isFinite(n) ? n : null;
  }
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

function tokenKeys(row: { token?: unknown; currency?: unknown } | null | undefined): string[] {
  if (!row) return [];
  const keys = [
    ...currencyKeys(String(row.token || '')),
    ...currencyKeys(String(row.currency || '')),
    ...currencyKeys(positionToken(row as DeskPosition)),
  ];
  return [...new Set(keys.filter(Boolean))];
}

/** Numeric XRP mark from a position, holding row, or formatted display string. */
export function holdingValueXrp(row: WalletHoldingRow | DeskPosition | null | undefined): number | null {
  if (!row) return null;
  const marked = finiteNumber((row as WalletHoldingRow).markXrp);
  if (marked != null) return marked;
  const fromPosition = positionValueXrp(row as DeskPosition);
  if (fromPosition != null) return fromPosition;
  return finiteNumber((row as WalletHoldingRow).valueXrp ?? (row as WalletHoldingRow).value_xrp);
}

/**
 * Real tracked desk trades for the open-position count.
 * Untracked leftovers marked under 0.1 XRP stay out, even if they still look open.
 */
export function isCountedOpenDeskPosition(position: DeskPosition | null | undefined): boolean {
  if (!isOpenTradePosition(position)) return false;
  const cost = positionCostXrp(position);
  const value = positionValueXrp(position);
  if (cost <= 0 && value != null && value < WALLET_HOLDINGS_DUST_XRP) return false;
  return true;
}

export function countedOpenDeskPositions<T extends DeskPosition>(positions: T[] | null | undefined): T[] {
  return openTradePositions(positions).filter((row) => isCountedOpenDeskPosition(row));
}

export function trackedOpenPositionKeys(positions: DeskPosition[] | null | undefined): Set<string> {
  const keys = new Set<string>();
  for (const row of countedOpenDeskPositions(positions)) {
    for (const key of tokenKeys(row)) keys.add(key);
  }
  return keys;
}

function rowMatchesOpenPosition(row: WalletHoldingRow | null | undefined, openKeys: Set<string>): boolean {
  return tokenKeys(row).some((key) => openKeys.has(key));
}

/**
 * Dust for the Wallet Holdings list: non-XRP, not a tracked open desk position,
 * and a known XRP mark under 0.1. Missing marks stay visible.
 */
export function isWalletHoldingsDust(
  row: WalletHoldingRow | null | undefined,
  openKeys: Set<string>,
): boolean {
  const token = positionToken(row as DeskPosition).toUpperCase();
  if (!token || token === 'XRP') return false;
  if (rowMatchesOpenPosition(row, openKeys)) return false;
  const value = holdingValueXrp(row);
  if (value == null) return false;
  return value < WALLET_HOLDINGS_DUST_XRP;
}

export function splitWalletHoldings<T extends WalletHoldingRow>(
  rows: T[] | null | undefined,
  positions: DeskPosition[] | null | undefined,
): { visible: T[]; dust: T[]; dustValueXrp: number } {
  const list = Array.isArray(rows) ? rows : [];
  const openKeys = trackedOpenPositionKeys(positions);
  const visible: T[] = [];
  const dust: T[] = [];
  let dustValueXrp = 0;
  for (const row of list) {
    if (isWalletHoldingsDust(row, openKeys)) {
      dust.push(row);
      const value = holdingValueXrp(row);
      if (value != null && Number.isFinite(value)) dustValueXrp += Math.max(0, value);
    } else {
      visible.push(row);
    }
  }
  return { visible, dust, dustValueXrp };
}

export function formatDustHoldingsLabel(count: number, totalXrp: number): string {
  const n = Math.max(0, Math.round(Number(count) || 0));
  const noun = n === 1 ? 'token' : 'tokens';
  const total = Number(totalXrp);
  const valueLabel = !Number.isFinite(total) || total < WALLET_HOLDINGS_DUST_LABEL_FLOOR_XRP
    ? '<0.01 XRP'
    : `${total.toFixed(2)} XRP`;
  return `Dust (${n} ${noun} · ${valueLabel})`;
}

const STATUS_LIMIT_KEYS = [
  'maxOpenPositions',
  'max_open_positions',
  'maxOpen',
  'max_open',
  'maxHoldings',
  'max_holdings',
  'openSlotCap',
  'open_slot_cap',
  'slotCap',
  'slot_cap',
  'positionLimit',
  'position_limit',
  'effectiveMaxOpen',
  'effective_max_open',
];

function positiveInt(value: unknown): number | null {
  const n = Number(value);
  if (!Number.isFinite(n) || n <= 0) return null;
  return Math.round(n);
}

/** Read the effective max open-position limit from a trading status payload. */
export function openPositionLimitFromStatus(status: unknown): number | null {
  if (!status || typeof status !== 'object') return null;
  const row = status as Record<string, unknown>;
  for (const key of STATUS_LIMIT_KEYS) {
    const n = positiveInt(row[key]);
    if (n != null) return n;
  }
  for (const nest of ['limits', 'buyLimits', 'buy_limits', 'desk', 'risk', 'slots']) {
    const nested = row[nest];
    if (nested && typeof nested === 'object') {
      const found = openPositionLimitFromStatus(nested);
      if (found != null) return found;
    }
  }
  return null;
}

export function formatOpenPositionsLabel(count: number, limit: number | null | undefined): string {
  const n = Math.max(0, Math.round(Number(count) || 0));
  if (limit != null && Number.isFinite(Number(limit)) && Number(limit) > 0) {
    return `Open positions: ${n} / ${Math.round(Number(limit))}`;
  }
  return `Open positions: ${n}`;
}
