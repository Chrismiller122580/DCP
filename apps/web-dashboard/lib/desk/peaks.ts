import { LEVEL5 } from './rules';
import type { ClosedPosition, OpenPosition, PeakRecord } from './types';

function tokenKey(value: string) {
  return String(value || '').toUpperCase();
}

function text(value: unknown): string | null {
  if (value == null) return null;
  const out = String(value).trim();
  return out ? out : null;
}

function finite(value: unknown): number | null {
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

function nearlyEqual(a: number, b: number, rel = 0.002) {
  if (!(a > 0) || !(b > 0)) return a === b;
  return Math.abs(a - b) / Math.max(a, b) <= rel;
}

export function normalizePeaks(raw: unknown): Record<string, PeakRecord> {
  if (!raw || typeof raw !== 'object') return {};
  const out: Record<string, PeakRecord> = {};
  for (const [key, value] of Object.entries(raw as Record<string, unknown>)) {
    if (!value || typeof value !== 'object') continue;
    const row = value as Record<string, unknown>;
    const peakPriceXrp = finite(row.peakPriceXrp);
    if (peakPriceXrp == null || !(peakPriceXrp > 0)) continue;
    out[tokenKey(key)] = {
      peakPriceXrp,
      peakExitValueXrp: finite(row.peakExitValueXrp) ?? 0,
      positionId: text(row.positionId ?? row.position_id),
      entryTx: text(row.entryTx ?? row.entry_tx),
      entryTime: text(row.entryTime ?? row.entry_time),
      entryPriceXrp: finite(row.entryPriceXrp ?? row.entry_price_xrp),
    };
  }
  return out;
}

export function peakHasIdentity(saved: PeakRecord | null | undefined): boolean {
  if (!saved) return false;
  return !!(text(saved.positionId) || text(saved.entryTx) || text(saved.entryTime));
}

function identityMatches(saved: PeakRecord, position: OpenPosition): boolean {
  const savedId = text(saved.positionId);
  const savedTx = text(saved.entryTx);
  const savedTime = text(saved.entryTime);
  const posId = text(position.positionId);
  const posTx = text(position.entryTx);
  const posTime = text(position.entryTime);

  if (savedId && posId) return savedId === posId;
  if (savedTx && posTx) return savedTx === posTx;
  if (savedTime && posTime) return savedTime === posTime;

  const savedEntry = finite(saved.entryPriceXrp);
  if (savedEntry != null && savedEntry > 0) return nearlyEqual(savedEntry, position.entryPriceXrp);
  return false;
}

function takeProfitCeiling(position: OpenPosition): number {
  if (position.takeProfitPrice != null && position.takeProfitPrice > 0) return position.takeProfitPrice;
  return position.entryPriceXrp * (1 + LEVEL5.takeProfitNetPct / 100);
}

function bookPeakIsFresh(position: OpenPosition): boolean {
  const recorded = position.peakPriceXrp;
  return recorded == null || recorded <= position.entryPriceXrp * (1 + 1e-9);
}

/**
 * Legacy peaks have no position identity. Keep them for a still-open trade, but
 * drop them when they clearly belong to a previous fill of the same token.
 */
function openedAfterStateUpdate(position: OpenPosition, stateUpdatedAt?: string | null): boolean {
  if (!stateUpdatedAt || !position.entryTime) return false;
  const opened = Date.parse(position.entryTime);
  const updated = Date.parse(stateUpdatedAt);
  return Number.isFinite(opened) && Number.isFinite(updated) && opened > updated;
}

function legacyPeakBelongs(
  saved: PeakRecord,
  position: OpenPosition,
  _closed: ClosedPosition[],
  stateUpdatedAt?: string | null,
): boolean {
  const savedEntry = finite(saved.entryPriceXrp);
  if (savedEntry != null && savedEntry > 0 && !nearlyEqual(savedEntry, position.entryPriceXrp)) {
    return false;
  }

  // A fill that opened after the last peak write cannot inherit an older trade's peak.
  if (openedAfterStateUpdate(position, stateUpdatedAt) && !nearlyEqual(saved.peakPriceXrp, position.entryPriceXrp)) {
    return false;
  }

  // A leftover peak from a prior trade sits in that trade's price regime. A
  // newly opened fill has not printed a higher book peak, so a saved peak above
  // this position's take-profit cannot belong to the fresh entry.
  if (bookPeakIsFresh(position) && saved.peakPriceXrp > takeProfitCeiling(position) * (1 + 1e-9)) {
    return false;
  }

  return true;
}

export function peakBelongsToPosition(
  saved: PeakRecord | null | undefined,
  position: OpenPosition,
  closed: ClosedPosition[] = [],
  stateUpdatedAt?: string | null,
): boolean {
  if (!saved || !(Number(saved.peakPriceXrp) > 0)) return false;
  if (peakHasIdentity(saved)) return identityMatches(saved, position);
  return legacyPeakBelongs(saved, position, closed, stateUpdatedAt);
}

export function applyPeaks(
  open: OpenPosition[],
  peaks: Record<string, PeakRecord> | unknown,
  closed: ClosedPosition[] = [],
  stateUpdatedAt?: string | null,
): OpenPosition[] {
  const book = normalizePeaks(peaks);
  return open.map((position) => {
    const saved = book[tokenKey(position.token)];
    const useSaved = peakBelongsToPosition(saved, position, closed, stateUpdatedAt);
    const basePeak = position.peakPriceXrp || position.entryPriceXrp;
    const baseExit = position.peakExitValueXrp || position.costBasisXrp;
    return {
      ...position,
      peakPriceXrp: useSaved ? Math.max(basePeak, saved.peakPriceXrp || 0) : basePeak,
      peakExitValueXrp: useSaved ? Math.max(baseExit, saved.peakExitValueXrp || 0) : baseExit,
    };
  });
}

export function prunePeaks(
  peaks: Record<string, PeakRecord> | unknown,
  open: OpenPosition[],
): Record<string, PeakRecord> {
  const book = normalizePeaks(peaks);
  const openKeys = new Set(open.map((position) => tokenKey(position.token)));
  const next: Record<string, PeakRecord> = {};
  for (const [key, value] of Object.entries(book)) {
    if (openKeys.has(tokenKey(key))) next[tokenKey(key)] = value;
  }
  return next;
}

export function peakRecordFor(
  position: OpenPosition,
  peakPriceXrp: number,
  peakExitValueXrp: number,
): PeakRecord {
  return {
    peakPriceXrp,
    peakExitValueXrp,
    positionId: text(position.positionId),
    entryTx: text(position.entryTx),
    entryTime: text(position.entryTime),
    entryPriceXrp: position.entryPriceXrp,
  };
}
