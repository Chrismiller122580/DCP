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
  maxPositionXrp: 500,
  minTradeXrp: 25,
  maxOpenPositions: 3,
  minSpendableBufferXrp: 10,
  trustlineReserveXrp: 0.2,
  stopLossPct: 8,
  takeProfitNetPct: 5,
  takeProfitBasis: 'net_after_costs' as const,
  trailingArmPct: 2.5,
  trailingTrailPct: 1.75,
  breakevenFloorPct: 2.5,
  timeStopFlatHours: 12,
  timeStopHardCapHours: 24,
  dailyLossLimitXrp: 80,
  cooldownAfterStopHours: 18,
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
} as const;

export const WRAPPED_TOKENS = new Set(['BTC', 'WETH', 'XLM', 'FLR', 'SHX', 'MXRP', 'ETH', 'SOLO-W']);
export const STABLE_NAMES = new Set(['USDC', 'USDT', 'USD', 'CNY', 'EUR', 'GBP', 'RLUSD', 'USDB', 'USDP']);
export const STABLE_USD_BAND: [number, number] = [0.9, 1.1];
export const TRADING_WALLET = 'rNBYkS1ZHSekLLoFHGAvbTtgAaXXi9Fm71';
export const SIZE_FIT_STEPS = [400, 300, 250, 200, 150, 100, 75, 50, 25];
