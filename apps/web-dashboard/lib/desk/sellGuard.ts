import { LEVEL5 } from './rules';

export type ExitKind = 'time_stop' | 'hard_cap' | 'stop_loss' | 'trailing_stop' | 'take_profit' | 'momentum_6h' | 'unknown';

export type SellGuardInput = {
  proceedsXrp: number;
  costSliceXrp: number;
  limitPrice?: number | null;
  stopLossPrice?: number | null;
  exitReason?: unknown;
  exitReasons?: unknown;
  body?: unknown;
};

export type SellGuardResult =
  | { ok: true; belowCost: boolean; exitKind: ExitKind; exitReason: string | null; lossPct: number; maxLossPct: number | null }
  | {
      ok: false;
      code: 'SELL_BELOW_COST' | 'SELL_LOSS_TOO_DEEP';
      belowCost: true;
      exitKind: ExitKind;
      exitReason: string | null;
      lossPct: number;
      maxLossPct: number | null;
      proceedsXrp: number;
      costSliceXrp: number;
    };

const TIME_STOP = new Set(['smart_time_stop', 'time_stop', 'smart-time-stop', 'time-stop']);
const HARD_CAP = new Set([
  'smart_time_stop_24h_cap',
  'time_stop_24h',
  'hard_time_stop',
  'smart_time_stop_24h',
  'time_stop_hard_cap',
  '24h_cap',
  '24h_hard_cap',
]);
const STOP_LOSS = new Set(['stop_loss', 'stop-loss', 'stop']);
const TRAILING = new Set(['trailing_stop', 'trailing-stop', 'trail']);
const TAKE_PROFIT = new Set(['take_profit', 'take-profit', 'tp', 'partial_take_profit_3pct', 'partial_take_profit']);
const MOMENTUM_6H = new Set(['momentum_6h_exit', 'momentum_6h', '6h_momentum_exit', 'momentum-6h-exit']);

function normReason(value: unknown): string {
  return String(value || '')
    .trim()
    .toLowerCase()
    .replace(/[\s-]+/g, '_');
}

function pushReason(out: string[], value: unknown) {
  if (value == null || value === '') return;
  if (Array.isArray(value)) {
    for (const item of value) pushReason(out, item);
    return;
  }
  if (typeof value === 'object') {
    const row = value as Record<string, unknown>;
    pushReason(out, row.exitReason ?? row.exit_reason ?? row.reason ?? row.why ?? row.trigger);
    pushReason(out, row.exitTriggers ?? row.exit_triggers ?? row.triggers);
    return;
  }
  const text = normReason(value);
  if (text) out.push(text);
}

/** Collect exit reason strings from the /execute body without requiring a single field name. */
export function collectExitReasons(body: unknown): string[] {
  const out: string[] = [];
  if (!body || typeof body !== 'object') return out;
  const row = body as Record<string, unknown>;
  pushReason(out, row.exitReason);
  pushReason(out, row.exit_reason);
  pushReason(out, row.reason);
  pushReason(out, row.why);
  pushReason(out, row.exitTriggers);
  pushReason(out, row.exit_triggers);
  pushReason(out, row.triggers);
  pushReason(out, row.metadata);
  pushReason(out, row.exit);
  pushReason(out, row.meta);
  return [...new Set(out)];
}

export function classifyExitKind(reasons: string[], body?: unknown): ExitKind {
  const set = new Set(reasons.map(normReason));
  const row = body && typeof body === 'object' ? (body as Record<string, unknown>) : {};
  const meta = row.metadata && typeof row.metadata === 'object' ? (row.metadata as Record<string, unknown>) : {};
  const hardFlag = row.hardCap === true || row.hard_cap === true || meta.hardCap === true || meta.hard_cap === true;
  const age = Number(row.ageHours ?? row.age_hours ?? meta.ageHours ?? meta.age_hours);
  const pastHardCap = hardFlag || (Number.isFinite(age) && age >= LEVEL5.timeStopHardCapHours);

  if ([...set].some((r) => STOP_LOSS.has(r))) return 'stop_loss';
  if ([...set].some((r) => HARD_CAP.has(r))) return 'hard_cap';
  if ([...set].some((r) => MOMENTUM_6H.has(r))) return 'momentum_6h';
  if ([...set].some((r) => TIME_STOP.has(r))) return pastHardCap ? 'hard_cap' : 'time_stop';
  if ([...set].some((r) => TRAILING.has(r))) return 'trailing_stop';
  if ([...set].some((r) => TAKE_PROFIT.has(r))) return 'take_profit';
  return 'unknown';
}

export function maxLossPctFor(kind: ExitKind): number | null {
  if (kind === 'time_stop') return LEVEL5.timeStopMaxLossPct;
  if (kind === 'momentum_6h') return LEVEL5.momentumExitMaxLossPct;
  if (kind === 'hard_cap' || kind === 'stop_loss') return LEVEL5.stopAndCapMaxLossPct;
  if (kind === 'trailing_stop') return LEVEL5.exitSlippagePct;
  return null;
}

function lossPct(proceedsXrp: number, costSliceXrp: number): number {
  if (!(costSliceXrp > 0)) return 0;
  return ((costSliceXrp - proceedsXrp) / costSliceXrp) * 100;
}

/**
 * Bounded-loss sell gate used by POST /api/v1/trading/execute.
 * Arbitrary sells below cost stay blocked. Reasoned time-stop / 6h-momentum / 24h-cap / stop-loss
 * exits may sell below cost up to the matching ceiling.
 */
export function evaluateSellGuard(input: SellGuardInput): SellGuardResult {
  const reasons = [
    ...collectExitReasons(input.body),
    ...collectExitReasons({ exitReason: input.exitReason, exitTriggers: input.exitReasons }),
  ];
  const unique = [...new Set(reasons)];
  const exitKind = classifyExitKind(unique, input.body);
  const exitReason = unique[0] || null;
  const proceeds = Number(input.proceedsXrp);
  const cost = Number(input.costSliceXrp);
  const loss = lossPct(proceeds, cost);
  const stop = Number(input.stopLossPrice);
  const limit = Number(input.limitPrice);
  const nearCost = !(cost > 0) || proceeds >= cost * LEVEL5.sellCostFloorRatio;
  const stopHit = stop > 0 && Number.isFinite(limit) && limit <= stop * 1.005;
  const allowedLoss = maxLossPctFor(exitKind) ?? (stopHit ? LEVEL5.stopAndCapMaxLossPct : null);

  if (nearCost) {
    return { ok: true, belowCost: false, exitKind, exitReason, lossPct: Math.max(0, loss), maxLossPct: allowedLoss };
  }

  const reasoned =
    exitKind === 'time_stop' ||
    exitKind === 'hard_cap' ||
    exitKind === 'stop_loss' ||
    exitKind === 'trailing_stop' ||
    exitKind === 'momentum_6h';
  if (!reasoned && !stopHit) {
    return {
      ok: false,
      code: 'SELL_BELOW_COST',
      belowCost: true,
      exitKind,
      exitReason,
      lossPct: loss,
      maxLossPct: allowedLoss,
      proceedsXrp: proceeds,
      costSliceXrp: cost,
    };
  }

  const ceiling = allowedLoss ?? LEVEL5.stopAndCapMaxLossPct;
  if (loss > ceiling + 1e-9) {
    return {
      ok: false,
      code: 'SELL_LOSS_TOO_DEEP',
      belowCost: true,
      exitKind,
      exitReason,
      lossPct: loss,
      maxLossPct: ceiling,
      proceedsXrp: proceeds,
      costSliceXrp: cost,
    };
  }

  return { ok: true, belowCost: true, exitKind, exitReason, lossPct: loss, maxLossPct: ceiling };
}

export function sellGuardRejectBody(token: string, result: Extract<SellGuardResult, { ok: false }>, stopLossPrice?: number | null) {
  return {
    ok: false as const,
    code: result.code,
    token,
    xrp: result.proceedsXrp,
    cost: result.costSliceXrp,
    stop: stopLossPrice && stopLossPrice > 0 ? stopLossPrice : null,
    exitReason: result.exitReason,
    exitKind: result.exitKind,
    lossPct: Number(result.lossPct.toFixed(4)),
    maxLossPct: result.maxLossPct,
  };
}
