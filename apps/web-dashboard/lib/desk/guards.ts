import { LEVEL5 } from './rules';
import type { ClosedPosition, DailyLossState } from './types';

export function isStopExit(c: ClosedPosition): boolean {
  const txt = [c.exitReason, c.stoppedOut ? 'stopped_out' : ''].filter(Boolean).join(' ').toLowerCase();
  const norm = txt.replace(/[_-]/g, ' ');
  const nonStop = norm.includes('time stop') || norm.includes('trailing stop');
  if (txt.includes('stop') && !nonStop) return true;
  if (c.stoppedOut === true) return true;
  const reason = String(c.exitReason || '').toLowerCase();
  return reason === 'stop' || reason === 'stop_loss' || reason === 'stop-loss';
}

export function nyDate(now: Date): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);
}

export function nextNyMidnightUtc(now: Date): Date {
  const today = nyDate(now);
  const [y, m, d] = today.split('-').map(Number);
  // Search forward hour-by-hour until NY date changes, then snap to that instant.
  let t = now.getTime();
  for (let i = 0; i < 36; i++) {
    t += 3600000;
    if (nyDate(new Date(t)) !== today) {
      // walk back to the first ms of the new NY day
      let lo = t - 3600000;
      let hi = t;
      while (hi - lo > 1000) {
        const mid = Math.floor((lo + hi) / 2);
        if (nyDate(new Date(mid)) === today) lo = mid;
        else hi = mid;
      }
      return new Date(hi);
    }
  }
  return new Date(Date.UTC(y, m - 1, d + 1, 5, 0, 0));
}

export function stopCooldownBlock(closed: ClosedPosition[], now: Date): string | null {
  let last: { time: Date; token: string } | null = null;
  for (const c of closed) {
    if (!isStopExit(c) || !c.closedAt) continue;
    const t = new Date(c.closedAt);
    if (Number.isNaN(t.getTime())) continue;
    if (!last || t > last.time) last = { time: t, token: c.token };
  }
  if (!last) return null;
  const until = new Date(last.time.getTime() + LEVEL5.cooldownAfterStopHours * 3600000);
  if (now < until) {
    return `cooldown after stop: ${last.token} stopped ${last.time.toISOString()}, no new entries until ${until.toISOString()} (${LEVEL5.cooldownAfterStopHours}h)`;
  }
  return null;
}

export function reentryCooldownBlock(token: string, currency: string, closed: ClosedPosition[], now: Date): string | null {
  const keys = new Set([token.toUpperCase(), currency.toUpperCase()]);
  const waived = new Set(LEVEL5.reentryCooldownWaivedTokens.map((t) => t.toUpperCase()));
  if ([...keys].some((k) => waived.has(k))) return null;
  let last: Date | null = null;
  for (const c of closed) {
    const names = [c.token, c.currency].filter(Boolean).map((x) => String(x).toUpperCase());
    if (!names.some((n) => keys.has(n)) || !c.closedAt) continue;
    const t = new Date(c.closedAt);
    if (Number.isNaN(t.getTime())) continue;
    if (!last || t > last) last = t;
  }
  if (!last) return null;
  const until = new Date(last.getTime() + LEVEL5.reentryCooldownHours * 3600000);
  if (now < until) {
    return `cooldown: ${token} sold ${last.toISOString()}, re-entry allowed after ${until.toISOString()}`;
  }
  return null;
}

export function drawdownState(opts: {
  walletXrp: number;
  peakXrp: number;
}): { peak: number; drawdownPct: number; pause: boolean; lifted: boolean; block: string | null; note: string | null } {
  const peak = Math.max(opts.peakXrp, opts.walletXrp);
  const dd = peak > 0 ? ((peak - opts.walletXrp) / peak) * 100 : 0;
  if (dd >= LEVEL5.drawdownPausePct && opts.walletXrp > LEVEL5.drawdownLiftAboveXrp) {
    return {
      peak,
      drawdownPct: dd,
      pause: false,
      lifted: true,
      block: null,
      note: `drawdown pause lifted: wallet ${opts.walletXrp.toFixed(2)} XRP is above ${LEVEL5.drawdownLiftAboveXrp} XRP, though ${dd.toFixed(1)}% below peak ${peak.toFixed(2)}`,
    };
  }
  if (dd >= LEVEL5.drawdownPausePct) {
    return {
      peak,
      drawdownPct: dd,
      pause: true,
      lifted: false,
      block: `drawdown pause: wallet ${opts.walletXrp.toFixed(2)} XRP is ${dd.toFixed(1)}% below peak ${peak.toFixed(2)} (>= ${LEVEL5.drawdownPausePct}%)`,
      note: null,
    };
  }
  return { peak, drawdownPct: dd, pause: false, lifted: false, block: null, note: null };
}

export function evaluateDailyLoss(opts: {
  now: Date;
  realizedToday: number;
  unrealized: number;
  previous: DailyLossState | null;
}): DailyLossState {
  const today = nyDate(opts.now);
  const day = round(opts.realizedToday + opts.unrealized, 6);
  const resets = nextNyMidnightUtc(opts.now);
  const prev = opts.previous;
  if (prev?.active && prev.date === today) {
    return {
      ...prev,
      dayNetPnlXrp: day,
      realizedNetPnlXrp: round(opts.realizedToday, 6),
      unrealizedNetPnlXrp: round(opts.unrealized, 6),
      checkedAt: opts.now.toISOString(),
    };
  }
  const state: DailyLossState = {
    active: false,
    date: today,
    dayNetPnlXrp: day,
    realizedNetPnlXrp: round(opts.realizedToday, 6),
    unrealizedNetPnlXrp: round(opts.unrealized, 6),
    limitXrp: LEVEL5.dailyLossLimitXrp,
    checkedAt: opts.now.toISOString(),
    resetsAt: resets.toISOString(),
  };
  if (day <= -LEVEL5.dailyLossLimitXrp) {
    state.active = true;
    state.triggeredAt = opts.now.toISOString();
    state.message = `Daily loss limit hit: day net P&L ${day >= 0 ? '+' : ''}${day.toFixed(4)} XRP <= -${LEVEL5.dailyLossLimitXrp} XRP (NY day ${today}). New entries paused until NY midnight. Exits and stops are not affected.`;
  }
  return state;
}

export function realizedOnNyDay(closed: ClosedPosition[], now: Date): number {
  const today = nyDate(now);
  let sum = 0;
  for (const c of closed) {
    if (!c.closedAt) continue;
    const t = new Date(c.closedAt);
    if (Number.isNaN(t.getTime()) || nyDate(t) !== today) continue;
    const v = c.realizedPnlNetXrp ?? c.realizedPnlXrp ?? 0;
    sum += Number(v) || 0;
  }
  return sum;
}

function round(n: number, d: number) {
  const p = 10 ** d;
  return Math.round(n * p) / p;
}
