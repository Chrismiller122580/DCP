import { prisma } from '@/lib/prisma';
import { getTrading } from '@/lib/tradingStore';

export const SWEEP_FLOOR_DEFAULT = 1000;
export const SWEEP_PCT_DEFAULT = 50;
export const ADMIN_PREFS_EMAIL = 'Cortlandblackstone@gmail.com';

export type SweepConfig = {
  pct: number;
  floor: number;
  time: string;
  lastDay: string | null;
  lastAmount?: number;
  lastHash?: string;
  [key: string]: unknown;
};

const SWEEP_FALLBACK: SweepConfig = {
  pct: SWEEP_PCT_DEFAULT,
  floor: SWEEP_FLOOR_DEFAULT,
  time: '14:00',
  lastDay: null,
};

function finiteNumber(value: unknown): number | null {
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

export async function loadAdminTradingPrefs(): Promise<Record<string, unknown>> {
  try {
    const user = await prisma.user.findUnique({
      where: { email: ADMIN_PREFS_EMAIL },
      select: { preferences: true },
    });
    if (user?.preferences) return user.preferences as unknown as Record<string, unknown>;
  } catch {
    /* Neon unavailable */
  }
  const stored = await getTrading('preferences', {});
  return stored && typeof stored === 'object' ? stored as Record<string, unknown> : {};
}

/** Effective sweep pct/floor: admin preferences override the stored sweep record. */
export async function loadEffectiveSweepConfig(): Promise<SweepConfig> {
  const stored = await getTrading('sweep', SWEEP_FALLBACK);
  const cfg: SweepConfig = {
    ...SWEEP_FALLBACK,
    ...(stored && typeof stored === 'object' ? stored : {}),
  };
  const prefs = await loadAdminTradingPrefs();
  const storePrefs = await getTrading('preferences', {});

  const pct =
    finiteNumber(prefs.sweepPct) ??
    finiteNumber((storePrefs as Record<string, unknown>)?.sweepPct) ??
    finiteNumber(cfg.pct) ??
    SWEEP_PCT_DEFAULT;
  const floor =
    finiteNumber(prefs.floorXrp) ??
    finiteNumber((storePrefs as Record<string, unknown>)?.floorXrp) ??
    finiteNumber(cfg.floor) ??
    SWEEP_FLOOR_DEFAULT;

  return { ...cfg, pct, floor };
}

export async function loadActiveGoalXrp(status?: Record<string, unknown> | null): Promise<number> {
  const prefs = await loadAdminTradingPrefs();
  const fromPrefs = finiteNumber(prefs.goalXrp);
  if (fromPrefs && fromPrefs > 0) return fromPrefs;
  const storePrefs = await getTrading('preferences', {});
  const fromStore = finiteNumber((storePrefs as Record<string, unknown>)?.goalXrp);
  if (fromStore && fromStore > 0) return fromStore;
  const goal = status?.goal;
  if (goal && typeof goal === 'object') {
    const target = finiteNumber((goal as Record<string, unknown>).target_xrp);
    if (target && target > 0) return target;
  }
  const numericGoal = finiteNumber(goal);
  if (numericGoal && numericGoal > 0) return numericGoal;
  const statusGoal = finiteNumber(status?.goalXrp);
  if (statusGoal && statusGoal > 0) return statusGoal;
  return 100;
}
