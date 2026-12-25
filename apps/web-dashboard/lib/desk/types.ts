export type DeskMode = 'shadow' | 'live';

export type BookLevel = { price: number; tok: number; xrp: number };

export type Market = {
  X: number;
  T: number;
  fee: number;
  spot: number;
  asks: BookLevel[];
  bids: BookLevel[];
};

export type TokenSnap = {
  token: string;
  currency: string;
  issuer: string;
  name?: string;
  poolXrp: number;
  vol24hXrp: number;
  vol6hXrp: number | null;
  move24hPct: number;
  usd: number | null;
  tags: string[];
};

export type ScanRow = {
  token: string;
  currency: string;
  issuer: string;
  reason: string;
  passed: boolean;
  inUniverse: boolean;
  needsTrustset: boolean | null;
  move24hPct: number;
  poolXrp: number;
  vol24hXrp: number;
  volPaceRatio: number | null;
  spreadPct: number | null;
  impactPct: number | null;
  netTpPct: number | null;
  costPct: number | null;
  coverageX: number | null;
  netTpXrp: number | null;
  sizeXrp: number | null;
  plannedSizeXrp: number | null;
  fittedXrp: number | null;
  fourHourUp: boolean | null;
};

export type OpenPosition = {
  token: string;
  currency: string;
  issuer: string;
  qty: number;
  entryPriceXrp: number;
  costBasisXrp: number;
  entryTime: string | null;
  timeStopUtc: string | null;
  stopLossPrice: number | null;
  takeProfitPrice: number | null;
  peakPriceXrp: number | null;
  peakExitValueXrp: number | null;
  breakevenActive: boolean;
  entryFeesAllocatedXrp: number;
  partialTakeProfitTaken?: boolean;
  positionId?: string | null;
  entryTx?: string | null;
  exitReason?: string;
  closedAt?: string;
};

export type PeakRecord = {
  peakPriceXrp: number;
  peakExitValueXrp: number;
  positionId?: string | null;
  entryTx?: string | null;
  entryTime?: string | null;
  entryPriceXrp?: number | null;
};

export type ClosedPosition = {
  token: string;
  currency?: string;
  issuer?: string;
  closedAt: string | null;
  exitReason?: string;
  stoppedOut?: boolean;
  realizedPnlXrp?: number;
  realizedPnlNetXrp?: number;
  tx?: string;
};

export type RealizedFill = {
  token: string;
  at: string | null;
  pnl: number;
  tx?: string;
  source: 'closed' | 'partial' | 'ledger';
};

export type ExitEval = {
  token: string;
  livePriceXrp: number;
  liveExitValueXrp: number;
  gainVsEntryPct: number;
  netUnrealizedPnlXrp: number;
  peakPriceXrp: number;
  peakGainPct: number;
  stopLossPrice: number | null;
  trailingArmed: boolean;
  trailingStopPriceXrp: number | null;
  takeProfitPrice: number | null;
  ageHours: number | null;
  timeStopState: string;
  exitDue: boolean;
  exitTriggers: string[];
  nearStop: boolean;
  partialExit: boolean;
  sellFraction: number;
};

export type GuardResult = {
  token: string;
  ok: boolean;
  blocks: string[];
  netTpPct: number | null;
  costPct: number | null;
  coverageX: number | null;
  netTpXrp: number | null;
  spreadPct: number | null;
  impactPct: number | null;
  sizeXrp: number;
  plannedSizeXrp: number | null;
  fittedXrp: number | null;
  sizeFitReason: string | null;
};

export type DailyLossState = {
  active: boolean;
  date: string;
  dayNetPnlXrp: number;
  realizedNetPnlXrp: number;
  unrealizedNetPnlXrp: number;
  limitXrp: number | null;
  checkedAt: string;
  resetsAt: string;
  message?: string;
  triggeredAt?: string;
};

export type DeskEvent = {
  type:
    | 'buy_fill'
    | 'sell_fill'
    | 'exit_trigger'
    | 'near_stop'
    | 'execute_error'
    | 'daily_loss_pause'
    | 'drawdown_pause'
    | 'regularkey_alert'
    | 'funding_alert'
    | 'goal_alert'
    | 'panel_press'
    | 'cron_error';
  at: string;
  detail: Record<string, unknown>;
};

export type DeskDecision = {
  at: string;
  mode: DeskMode;
  profile: string;
  scan: ScanRow[];
  exits: ExitEval[];
  plannedEntry: ScanRow | null;
  globalBlocks: string[];
  dailyLoss: DailyLossState | null;
  drawdown: Record<string, unknown>;
  panel: Record<string, unknown> | null;
  events: DeskEvent[];
  submitted: boolean;
  notes: string[];
};
