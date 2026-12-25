import { decodeCurrency, tokenName } from './currency';
import { LEVEL5 } from './rules';
import type { ClosedPosition, OpenPosition, RealizedFill } from './types';

function num(v: unknown, fallback = 0) {
  const n = Number(v);
  return Number.isFinite(n) ? n : fallback;
}

function isoTime(v: unknown): string | null {
  if (v == null || v === '') return null;
  const t = Date.parse(String(v));
  return Number.isFinite(t) ? new Date(t).toISOString() : null;
}

function optionalText(...values: unknown[]): string | null {
  for (const value of values) {
    if (value == null) continue;
    const text = String(value).trim();
    if (text) return text;
  }
  return null;
}

/** Prefer an explicit entry/open timestamp; otherwise derive it from the 12h time stop. */
export function resolveEntryTime(raw: Record<string, unknown>): { entryTime: string | null; timeStopUtc: string | null } {
  const timeStopUtc = isoTime(raw.time_stop_utc ?? raw.timeStopUtc ?? raw.time_stop);
  const direct = isoTime(
    raw.entry_time ??
      raw.entry_time_utc ??
      raw.entryTime ??
      raw.opened_at ??
      raw.openedAt ??
      raw.open_time ??
      raw.bought_at ??
      raw.buy_time,
  );
  if (direct) return { entryTime: direct, timeStopUtc };
  if (timeStopUtc) {
    const derived = new Date(Date.parse(timeStopUtc) - LEVEL5.timeStopFlatHours * 3600000).toISOString();
    return { entryTime: derived, timeStopUtc };
  }
  return { entryTime: null, timeStopUtc };
}

export function attachLedgerEntryTimes(
  open: OpenPosition[],
  lots: Record<string, { openedAt: string | null }>,
): OpenPosition[] {
  return open.map((p) => {
    if (p.entryTime) return p;
    const lot = lots[p.token.toUpperCase()] || lots[decodeCurrency(p.currency).toUpperCase()];
    if (!lot?.openedAt) return p;
    const timeStopUtc = p.timeStopUtc || new Date(Date.parse(lot.openedAt) + LEVEL5.timeStopFlatHours * 3600000).toISOString();
    return { ...p, entryTime: lot.openedAt, timeStopUtc };
  });
}

export function normalizeOpen(raw: unknown): OpenPosition[] {
  const rows = Array.isArray(raw)
    ? raw
    : raw && typeof raw === 'object' && Array.isArray((raw as { open_positions?: unknown[] }).open_positions)
      ? (raw as { open_positions: unknown[] }).open_positions
      : [];
  const out: OpenPosition[] = [];
  for (const item of rows) {
    if (!item || typeof item !== 'object') continue;
    const p = item as Record<string, unknown>;
    const qty = num(p.qty ?? p.token_qty ?? p.amount);
    if (!(qty > 0) && p.status === 'closed') continue;
    if (!(qty > 0)) continue;
    const currency = String(p.currency || p.token || '');
    const token = tokenName(currency, String(p.token || '')).toUpperCase();
    const times = resolveEntryTime(p);
    out.push({
      token,
      currency,
      issuer: String(p.issuer || ''),
      qty,
      entryPriceXrp: num(p.entry_price_xrp ?? p.entryPriceXrp),
      costBasisXrp: num(p.cost_basis_remaining_xrp ?? p.cost_basis_xrp ?? p.costBasisXrp ?? p.xrp_spent),
      entryTime: times.entryTime,
      timeStopUtc: times.timeStopUtc,
      stopLossPrice: p.stop_loss_price != null ? num(p.stop_loss_price) : p.stopLossPrice != null ? num(p.stopLossPrice) : null,
      takeProfitPrice: p.take_profit_price != null ? num(p.take_profit_price) : p.takeProfitPrice != null ? num(p.takeProfitPrice) : null,
      peakPriceXrp: p.peak_price_xrp != null ? num(p.peak_price_xrp) : null,
      peakExitValueXrp: p.peak_exit_value_xrp != null ? num(p.peak_exit_value_xrp) : null,
      breakevenActive: p.breakeven_active === true,
      entryFeesAllocatedXrp: num((p.fees as { entry_fees_allocated_xrp?: unknown } | undefined)?.entry_fees_allocated_xrp ?? p.entry_fees_paid_xrp),
      partialTakeProfitTaken: partialTakeProfitTaken(p),
      positionId: optionalText(p.position_id, p.positionId, p.id),
      entryTx: optionalText(p.entry_tx, p.entryTx, p.buy_tx, p.buyTx, p.open_tx, p.openTx, p.tx, p.hash),
    });
  }
  return out.filter((p) => p.issuer && p.entryPriceXrp > 0);
}

export function normalizeClosed(raw: unknown): ClosedPosition[] {
  const rows = Array.isArray(raw)
    ? raw
    : raw && typeof raw === 'object' && Array.isArray((raw as { closed_positions?: unknown[] }).closed_positions)
      ? (raw as { closed_positions: unknown[] }).closed_positions
      : [];
  const out: ClosedPosition[] = [];
  for (const item of rows) {
    if (!item || typeof item !== 'object') continue;
    const p = item as Record<string, unknown>;
    if (p.status && p.status !== 'closed' && !p.closed_at && !p.closedAt) continue;
    const token = tokenName(String(p.currency || ''), String(p.token || '')).toUpperCase();
    if (!token) continue;
    out.push({
      token,
      currency: p.currency ? String(p.currency) : undefined,
      issuer: p.issuer ? String(p.issuer) : undefined,
      closedAt: (p.closed_at as string) || (p.closedAt as string) || null,
      exitReason: String(p.exit_reason || p.exitReason || p.exit_via || p.close_reason || p.status || ''),
      stoppedOut: p.stopped_out === true,
      realizedPnlXrp: p.realized_pnl_xrp != null ? num(p.realized_pnl_xrp) : undefined,
      realizedPnlNetXrp: p.realized_pnl_net_xrp != null ? num(p.realized_pnl_net_xrp) : undefined,
      tx: p.tx ? String(p.tx) : p.hash ? String(p.hash) : undefined,
    });
  }
  return out;
}

function partialRows(raw: unknown): Record<string, unknown>[] {
  if (!Array.isArray(raw)) return [];
  return raw.filter((row) => row && typeof row === 'object') as Record<string, unknown>[];
}

function partialTakeProfitTaken(p: Record<string, unknown>): boolean {
  if (p.partial_take_profit_taken === true || p.partialTakeProfitTaken === true || p.partial_tp_taken === true) return true;
  return partialRows(p.partial_exits ?? p.partialExits).some((row) => {
    const reason = String(row.exit_reason || row.exitReason || row.reason || row.why || '').toLowerCase();
    return reason.includes('partial_take_profit');
  });
}

export function partialFillsFromPositions(raw: unknown): RealizedFill[] {
  const rows = Array.isArray(raw)
    ? raw
    : raw && typeof raw === 'object' && Array.isArray((raw as { open_positions?: unknown[] }).open_positions)
      ? (raw as { open_positions: unknown[] }).open_positions
      : [];
  const out: RealizedFill[] = [];
  for (const item of rows) {
    if (!item || typeof item !== 'object') continue;
    const p = item as Record<string, unknown>;
    const token = tokenName(String(p.currency || ''), String(p.token || '')).toUpperCase();
    for (const pe of partialRows(p.partial_exits ?? p.partialExits)) {
      const pnl = pe.realized_pnl_net_xrp ?? pe.realizedPnlNetXrp ?? pe.realized_pnl_xrp ?? pe.pnl;
      if (pnl == null || !Number.isFinite(Number(pnl))) continue;
      out.push({
        token: tokenName(String(pe.currency || p.currency || ''), String(pe.token || token)).toUpperCase(),
        at: isoTime(pe.at ?? pe.closed_at ?? pe.time),
        pnl: Number(pnl),
        tx: pe.tx ? String(pe.tx) : pe.hash ? String(pe.hash) : undefined,
        source: 'partial',
      });
    }
  }
  return out;
}

export function partialFillsFromStatus(status: unknown): RealizedFill[] {
  if (!status || typeof status !== 'object') return [];
  const s = status as Record<string, unknown>;
  const goal = s.goal && typeof s.goal === 'object' ? (s.goal as Record<string, unknown>) : {};
  const rows = [
    ...partialRows(s.partial_exits),
    ...partialRows(s.partial_exits_counted),
    ...partialRows(goal.partial_exits_counted),
    ...partialRows(goal.partial_exits),
  ];
  const out: RealizedFill[] = [];
  const seen = new Set<string>();
  for (const pe of rows) {
    const pnl = pe.realized_pnl_net_xrp ?? pe.realizedPnlNetXrp ?? pe.realized_pnl_xrp ?? pe.pnl;
    if (pnl == null || !Number.isFinite(Number(pnl))) continue;
    const tx = pe.tx ? String(pe.tx) : pe.hash ? String(pe.hash) : undefined;
    const at = isoTime(pe.at ?? pe.closed_at ?? pe.time);
    const token = String(pe.token || '').toUpperCase();
    const key = tx || `${token}|${at}|${pnl}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ token, at, pnl: Number(pnl), tx, source: 'partial' });
  }
  return out;
}

export function heldSet(open: OpenPosition[], lines: { currency: string; balance: string }[]): Set<string> {
  const held = new Set<string>();
  for (const p of open) {
    held.add(p.token.toUpperCase());
    held.add(p.currency.toUpperCase());
  }
  for (const l of lines) {
    if (Math.abs(Number(l.balance)) > 0) {
      held.add(String(l.currency).toUpperCase());
      held.add(decodeCurrency(l.currency).toUpperCase());
    }
  }
  return held;
}
