/** Saved user preference lives in trading buy-limits.maxSpreadPct. */
export const DEFAULT_MAX_SPREAD_PCT = 2.0;

export function savedMaxSpreadPct(limits: unknown, fallback = DEFAULT_MAX_SPREAD_PCT): number {
  const raw = limits && typeof limits === 'object' ? (limits as { maxSpreadPct?: unknown }).maxSpreadPct : limits;
  const n = Number(raw);
  return Number.isFinite(n) && n > 0 ? n : fallback;
}

export function spreadOverCap(spread: number | null, maxSpreadPct: number): boolean {
  return spread == null || !(spread <= maxSpreadPct + 1e-9);
}

export function spreadFailMessage(spread: number | null, maxSpreadPct: number): string {
  if (spread == null) return 'no book';
  return `spread ${Number(spread.toFixed(3))}% over ${maxSpreadPct}%`;
}
