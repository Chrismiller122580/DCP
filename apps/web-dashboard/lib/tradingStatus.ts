import { loadActiveGoalXrp } from '@/lib/sweepConfig';
import { loadSweepLedgerSnapshot, type LastSweep } from '@/lib/sweepLedger';

function finiteNumber(value: unknown): number | null {
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

function netPnlOf(status: Record<string, unknown>): number | null {
  const goal = status.goal;
  if (goal && typeof goal === 'object') {
    const nested = finiteNumber((goal as Record<string, unknown>).net_trading_pnl_xrp);
    if (nested != null) return nested;
  }
  return finiteNumber(status.netPnlAfterFees) ?? finiteNumber(status.netPnl) ?? finiteNumber(status.net_trading_pnl_xrp);
}

function rewriteGoalNote(note: unknown, goal: number): string {
  const text = String(note || '').trim();
  const next = `excluded from +${goal} goal`;
  if (!text) return next;
  if (/excluded from \+\d+(\.\d+)? goal/i.test(text)) {
    return text.replace(/excluded from \+\d+(\.\d+)? goal/i, next);
  }
  if (/\+20\b/.test(text)) return text.replace(/\+20\b/g, `+${goal}`);
  return text;
}

function lastSweepTime(value: unknown): number {
  if (!value || typeof value !== 'object') return 0;
  const row = value as Record<string, unknown>;
  const raw = row.at || row.time || row.date || row.timestamp;
  const ms = raw ? new Date(String(raw)).getTime() : 0;
  return Number.isFinite(ms) ? ms : 0;
}

function mergeLastSweep(stored: unknown, ledger: LastSweep | null, goal: number): Record<string, unknown> | unknown {
  const prev = stored && typeof stored === 'object' ? { ...(stored as Record<string, unknown>) } : {};
  if (!ledger) {
    if (!stored || typeof stored !== 'object') return stored ?? null;
    return { ...prev, note: rewriteGoalNote(prev.note, goal) };
  }
  const storedMs = lastSweepTime(stored);
  const ledgerMs = ledger.at ? new Date(ledger.at).getTime() : 0;
  const useLedger = !storedMs || ledgerMs >= storedMs;
  const amount = useLedger ? ledger.amount : finiteNumber(prev.amount ?? prev.amount_xrp ?? prev.xrp) ?? ledger.amount;
  const at = useLedger ? ledger.at : (prev.at || prev.time || ledger.at);
  return {
    ...prev,
    amount,
    amount_xrp: amount,
    xrp: amount,
    hash: useLedger ? ledger.hash : (prev.hash || ledger.hash),
    at,
    time: at,
    note: rewriteGoalNote(prev.note, goal),
  };
}

/**
 * Overlay live sweep + goal fields onto the stored bot status.
 * progress_pct is clamped to 0–100 so a progress bar never goes negative;
 * progress_pct_raw keeps the signed percent when net P&L is below zero.
 */
export async function enrichTradingStatus(status: Record<string, unknown> | null | undefined) {
  const base = status && typeof status === 'object' ? { ...status } : {};
  const goal = await loadActiveGoalXrp(base);
  const snapshot = await loadSweepLedgerSnapshot();
  const net = netPnlOf(base);
  const rawPct = goal > 0 && net != null ? (net / goal) * 100 : 0;
  const progressPct = Math.max(0, Math.min(100, rawPct));

  const prevGoal = base.goal && typeof base.goal === 'object' ? { ...(base.goal as Record<string, unknown>) } : {};
  const prevProgress = base.goal_progress && typeof base.goal_progress === 'object'
    ? { ...(base.goal_progress as Record<string, unknown>) }
    : {};

  return {
    ...base,
    last_sweep: mergeLastSweep(base.last_sweep, snapshot.lastSweep, goal),
    goal: {
      ...prevGoal,
      target_xrp: goal,
      net_trading_pnl_xrp: net ?? prevGoal.net_trading_pnl_xrp ?? null,
    },
    goal_progress: {
      ...prevProgress,
      target_xrp: goal,
      net_trading_pnl_xrp: net,
      progress_pct: Math.round(progressPct * 100) / 100,
      progress_pct_raw: Math.round(rawPct * 100) / 100,
      clamped_to_zero: rawPct < 0,
      note: rawPct < 0
        ? 'progress_pct is clamped to 0 while net P&L is negative; progress_pct_raw keeps the signed value.'
        : prevProgress.note,
    },
  };
}
