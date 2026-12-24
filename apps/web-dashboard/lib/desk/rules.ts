/** Level 5 Aggressive — exact production desk numbers. */
export const LEVEL5 = {
  profile: 'aggressive',
  riskLevel: 5,
  minPoolXrp: 25_000,
  min24hVolumeXrp: 5_000,
  entryMoveMinPct: 3.5,
  entryMoveMaxPct: 20,
  minVolPaceRatio: 1.0,
  maxSpreadPct: 2.0,
  maxEntrySlippagePct: 1.25,
  positionSizePctOfSpendable: 40,
  maxPositionXrp: 400,
  minTradeXrp: 25,
  maxOpenPositions: 4,
  maxOpenPositionsFifthSlot: 5,
  fifthSlotSpendableXrp: 600,
  minSpendableBufferXrp: 10,
  trustlineReserveXrp: 0.2,
  stopLossPct: 8,
  takeProfitNetPct: 5,
  takeProfitBasis: 'net_after_costs' as const,
  trailingArmPct: 1.5,
  trailingTrailPct: 1.0,
  breakevenFloorPct: 0.25,
  timeStopFlatHours: 12,
  timeStopHardCapHours: 24,
  dailyLossLimitXrp: 80,
  cooldownAfterStopHours: 0,
  reentryCooldownHours: 6,
  reentryCooldownWaivedTokens: ['FUZZY'],
  drawdownPausePct: 12,
  drawdownLiftAboveXrp: 1_000,
  minNetTpPct: 5,
  minCostCoverageX: 2,
  minNetProfitXrp: 0.05,
  /** DCP /execute pays no Xaman fee. */
  roundTripFeePct: 0,
  xamanFeePctPerSide: 0,
  networkFeeXrp: 0.000012,
  entryLimitAskCap: 1.0125,
  fourHourLedgers: 4100,
  nearStopWarnPct: 1.0,
  sizeToFit: true,
  /** Smart 12h time-stop may sell this far below cost. */
  timeStopMaxLossPct: 2.0,
  /** Matches live desk sell slip of 0.97 on non-TP exits. */
  exitSlippagePct: 3.0,
  /** Stop-loss and 24h hard-cap sells may go this far below cost (stop + exit slip). */
  stopAndCapMaxLossPct: 11.0,
  /** Existing /execute near-cost buffer: proceeds >= cost * this still counts as not below cost. */
  sellCostFloorRatio: 0.995,
} as const;

export const WRAPPED_TOKENS = new Set(['BTC', 'WETH', 'XLM', 'FLR', 'SHX', 'MXRP', 'ETH', 'SOLO-W']);
export const STABLE_NAMES = new Set(['USDC', 'USDT', 'USD', 'CNY', 'EUR', 'GBP', 'RLUSD', 'USDB', 'USDP']);
export const STABLE_USD_BAND: [number, number] = [0.9, 1.1];
export const TRADING_WALLET = 'rNBYkS1ZHSekLLoFHGAvbTtgAaXXi9Fm71';
export const SIZE_FIT_STEPS = [400, 300, 250, 200, 150, 100, 75, 50, 25];

/** Old DCP default before Level 5 alignment. */
export const LEGACY_DEFAULT_MAX_HOLDINGS = 3;
export const DEFAULT_MAX_HOLDINGS = LEVEL5.maxOpenPositions;
export const DEFAULT_COOLDOWN_HOURS = 0;

export function alignedMaxHoldings(saved: unknown): number {
  const n = Number(saved);
  if (!Number.isFinite(n) || n <= 0) return DEFAULT_MAX_HOLDINGS;
  const rounded = Math.max(1, Math.min(12, Math.round(n)));
  if (rounded === LEGACY_DEFAULT_MAX_HOLDINGS) return DEFAULT_MAX_HOLDINGS;
  return rounded;
}

export function alignedCooldownHours(saved: unknown): number {
  const allowed = [0, 3, 6, 12, 24];
  const n = Number(saved);
  if (allowed.includes(n)) return n;
  return DEFAULT_COOLDOWN_HOURS;
}

/** Base 4 slots, or 5 when spendable XRP is over 600 and the aligned cap is the Level 5 base. */
export function maxOpenSlots(spendableXrp?: number | null, savedMaxHoldings?: unknown): number {
  const base = alignedMaxHoldings(savedMaxHoldings);
  if (
    base === LEVEL5.maxOpenPositions &&
    spendableXrp != null &&
    Number.isFinite(spendableXrp) &&
    spendableXrp > LEVEL5.fifthSlotSpendableXrp
  ) {
    return LEVEL5.maxOpenPositionsFifthSlot;
  }
  return base;
}
