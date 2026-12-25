import { LEVEL5 } from './rules';
import type { ExitEval, OpenPosition } from './types';

export function lockedStops(entry: number, tpGrossPct: number) {
  return {
    stopLossPrice: entry * (1 - LEVEL5.stopLossPct / 100),
    takeProfitPrice: entry * (1 + tpGrossPct / 100),
    breakevenTriggerPrice: entry * (1 + LEVEL5.trailingArmPct / 100),
  };
}

export function evaluateExit(opts: {
  position: OpenPosition;
  livePrice: number;
  liveExitValue: number;
  netUnrealized: number;
  now?: Date;
  volPaceRatio?: number | null;
}): ExitEval {
  const p = opts.position;
  const now = opts.now ?? new Date();
  const entry = p.entryPriceXrp;
  const px = opts.livePrice;
  const peakPx = Math.max(p.peakPriceXrp || entry, px, entry);
  const gainPct = entry > 0 ? (px / entry - 1) * 100 : 0;
  const peakGainPct = entry > 0 ? (peakPx / entry - 1) * 100 : 0;
  const netPct = p.costBasisXrp > 0 ? (opts.netUnrealized / p.costBasisXrp) * 100 : 0;
  const triggers: string[] = [];

  const sl = p.stopLossPrice ?? (entry > 0 ? entry * (1 - LEVEL5.stopLossPct / 100) : null);
  if (sl != null && px <= sl) triggers.push('stop_loss');

  const armed = peakGainPct >= LEVEL5.trailingArmPct - 1e-9 || p.breakevenActive;
  const floor = entry * (1 + LEVEL5.breakevenFloorPct / 100);
  const tstop = armed ? Math.max(floor, peakPx * (1 - LEVEL5.trailingTrailPct / 100)) : null;
  if (armed && tstop != null && px <= tstop) triggers.push('trailing_stop');

  const tp = p.takeProfitPrice;
  if (tp != null && px >= tp) triggers.push('take_profit');

  const t0 = p.entryTime ? Date.parse(p.entryTime) : NaN;
  const stopAt = p.timeStopUtc ? Date.parse(p.timeStopUtc) : NaN;
  let ageH: number | null = Number.isFinite(t0) ? (now.getTime() - t0) / 3600000 : null;
  if (ageH == null && Number.isFinite(stopAt)) {
    ageH = LEVEL5.timeStopFlatHours + (now.getTime() - stopAt) / 3600000;
  }
  let tsState = `before_${LEVEL5.timeStopFlatHours}h`;
  if (ageH != null) {
    const hardCap = Number.isFinite(stopAt)
      ? now.getTime() >= stopAt + LEVEL5.timeStopFlatHours * 3600000
      : ageH >= LEVEL5.timeStopHardCapHours;
    const flatDue = Number.isFinite(stopAt) ? now.getTime() >= stopAt : ageH >= LEVEL5.timeStopFlatHours;
    if (hardCap) {
      triggers.push('smart_time_stop_24h_cap');
      tsState = 'hard_cap_reached';
    } else if (flatDue) {
      if (opts.netUnrealized <= 0) {
        triggers.push('smart_time_stop');
        tsState = `past_${LEVEL5.timeStopFlatHours}h_flat_or_red`;
      } else {
        tsState = 'extended_in_profit';
      }
    }
  }

  const volPace = opts.volPaceRatio;
  if (
    ageH != null &&
    ageH >= LEVEL5.momentumExitHours &&
    netPct <= LEVEL5.momentumExitMaxNetPct + 1e-9 &&
    volPace != null &&
    volPace < LEVEL5.momentumExitMaxVolPace
  ) {
    triggers.push('momentum_6h_exit');
  }

  const fullExit = triggers.some((reason) => reason !== 'partial_take_profit_3pct');
  const partialDue =
    !fullExit &&
    !p.partialTakeProfitTaken &&
    netPct >= LEVEL5.partialTakeProfitNetPct - 1e-9;
  if (partialDue) triggers.push('partial_take_profit_3pct');

  const nearStop =
    !triggers.length &&
    ((sl != null && px > sl && ((px - sl) / sl) * 100 <= LEVEL5.nearStopWarnPct) ||
      (tstop != null && px > tstop && ((px - tstop) / tstop) * 100 <= LEVEL5.nearStopWarnPct));

  return {
    token: p.token,
    livePriceXrp: px,
    liveExitValueXrp: opts.liveExitValue,
    gainVsEntryPct: round(gainPct, 3),
    netUnrealizedPnlXrp: round(opts.netUnrealized, 6),
    peakPriceXrp: peakPx,
    peakGainPct: round(peakGainPct, 3),
    stopLossPrice: sl,
    trailingArmed: armed,
    trailingStopPriceXrp: tstop,
    takeProfitPrice: tp,
    ageHours: ageH == null ? null : round(ageH, 3),
    timeStopState: tsState,
    exitDue: triggers.length > 0,
    exitTriggers: triggers,
    nearStop,
    partialExit: partialDue,
    sellFraction: partialDue ? LEVEL5.partialTakeProfitFraction : 1,
  };
}

export function netUnrealized(opts: {
  exitValue: number;
  costBasis: number;
  entryFees: number;
  xamanFeePct?: number;
}): number {
  const feePct = opts.xamanFeePct ?? LEVEL5.xamanFeePctPerSide;
  return opts.exitValue * (1 - feePct / 100) - LEVEL5.networkFeeXrp - opts.costBasis - opts.entryFees;
}

function round(n: number, d: number) {
  const p = 10 ** d;
  return Math.round(n * p) / p;
}
