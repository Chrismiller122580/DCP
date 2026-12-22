import { nyDate } from './guards';
import { partialFillsFromPositions, partialFillsFromStatus } from './positions';
import type { ClosedPosition, RealizedFill } from './types';

function onNyDay(at: string | null, today: string): boolean {
  if (!at) return false;
  const t = new Date(at);
  return !Number.isNaN(t.getTime()) && nyDate(t) === today;
}

function closeEnough(a: RealizedFill, b: RealizedFill): boolean {
  if (a.tx && b.tx) return a.tx.toUpperCase() === b.tx.toUpperCase();
  if (a.token.toUpperCase() !== b.token.toUpperCase()) return false;
  if (!a.at || !b.at) return false;
  return Math.abs(Date.parse(a.at) - Date.parse(b.at)) <= 120000;
}

export function fillsFromClosed(closed: ClosedPosition[]): RealizedFill[] {
  const out: RealizedFill[] = [];
  for (const c of closed) {
    const pnl = c.realizedPnlNetXrp ?? c.realizedPnlXrp;
    if (pnl == null || !Number.isFinite(Number(pnl))) continue;
    out.push({
      token: c.token,
      at: c.closedAt,
      pnl: Number(pnl),
      tx: c.tx,
      source: c.exitReason === 'ledger_sell' ? 'ledger' : 'closed',
    });
  }
  return out;
}

export function mergeRealizedFills(fills: RealizedFill[]): RealizedFill[] {
  const rank = { closed: 0, partial: 1, ledger: 2 };
  const ordered = [...fills].sort((a, b) => rank[a.source] - rank[b.source]);
  const kept: RealizedFill[] = [];
  for (const fill of ordered) {
    if (kept.some((prev) => closeEnough(prev, fill))) continue;
    kept.push(fill);
  }
  return kept;
}

export function dailyRealizedPnl(opts: {
  now: Date;
  closed: ClosedPosition[];
  storedPos: unknown;
  storedStatus: unknown;
  ledgerFills?: RealizedFill[];
}): number {
  const today = nyDate(opts.now);
  const fills = mergeRealizedFills([
    ...fillsFromClosed(opts.closed.filter((c) => c.exitReason !== 'ledger_sell')),
    ...partialFillsFromPositions(opts.storedPos),
    ...partialFillsFromStatus(opts.storedStatus),
    ...(opts.ledgerFills || []),
    ...fillsFromClosed(opts.closed.filter((c) => c.exitReason === 'ledger_sell')),
  ]);
  let sum = 0;
  for (const fill of fills) {
    if (!onNyDay(fill.at, today)) continue;
    sum += fill.pnl;
  }
  return round(sum, 6);
}

function round(n: number, d: number) {
  const p = 10 ** d;
  return Math.round(n * p) / p;
}
