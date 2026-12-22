import { decodeCurrency, tokenName } from './currency';
import type { ClosedPosition, OpenPosition } from './types';

function num(v: unknown, fallback = 0) {
  const n = Number(v);
  return Number.isFinite(n) ? n : fallback;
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
    out.push({
      token,
      currency,
      issuer: String(p.issuer || ''),
      qty,
      entryPriceXrp: num(p.entry_price_xrp ?? p.entryPriceXrp),
      costBasisXrp: num(p.cost_basis_remaining_xrp ?? p.cost_basis_xrp ?? p.costBasisXrp ?? p.xrp_spent),
      entryTime: (p.entry_time as string) || (p.entry_time_utc as string) || (p.entryTime as string) || null,
      stopLossPrice: p.stop_loss_price != null ? num(p.stop_loss_price) : p.stopLossPrice != null ? num(p.stopLossPrice) : null,
      takeProfitPrice: p.take_profit_price != null ? num(p.take_profit_price) : p.takeProfitPrice != null ? num(p.takeProfitPrice) : null,
      peakPriceXrp: p.peak_price_xrp != null ? num(p.peak_price_xrp) : null,
      peakExitValueXrp: p.peak_exit_value_xrp != null ? num(p.peak_exit_value_xrp) : null,
      breakevenActive: p.breakeven_active === true,
      entryFeesAllocatedXrp: num((p.fees as { entry_fees_allocated_xrp?: unknown } | undefined)?.entry_fees_allocated_xrp ?? p.entry_fees_paid_xrp),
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
    });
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
