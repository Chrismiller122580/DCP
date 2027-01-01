import { getTrading, setTrading } from '@/lib/tradingStore';
import { safeMemberId } from '@/lib/ids';
import { MIN_TRADE_XRP, MAX_TRADE_XRP } from '@/lib/signer/rules';
import { configuredMemberFeePct, resolveMemberFeePct } from '@/lib/memberFeeRate';

export type MemberAutoMode = 'shadow' | 'live';

export type MemberAutoConfig = {
  enabled: boolean;
  mode: MemberAutoMode;
  minTradeXrp: number;
  maxTradeXrp: number;
  regularKey: string | null;
  regularKeyVerifiedAt: string | null;
  feeModel: 'prepaid';
  feeBalanceXrp: number;
  feePct: number;
  updatedAt: string;
};

export type MemberAutoStatus = {
  enabled: boolean;
  mode: MemberAutoMode;
  lastDecision: string | null;
  at: string | null;
  plannedEntry?: string | null;
  submitted?: boolean;
  scanCount?: number;
  notes?: string[];
};

export const OWNER_TRADING_KEYS = [
  'positions',
  'status',
  'buy-limits',
  'key_envelope',
  'desk-shadow-latest',
  'desk-shadow-log',
  'desk-shadow-state',
  'desk-mode',
  'signer',
  'scan-reasons',
] as const;

const DEFAULT_MIN = MIN_TRADE_XRP;
const DEFAULT_MAX = MAX_TRADE_XRP;

export function memberConfigKey(memberId: string): string {
  if (!safeMemberId(memberId)) throw new Error('invalid member id');
  return `member:${memberId}:config`;
}

export function memberPositionsKey(memberId: string): string {
  if (!safeMemberId(memberId)) throw new Error('invalid member id');
  return `member:${memberId}:positions`;
}

export function memberStatusKey(memberId: string): string {
  if (!safeMemberId(memberId)) throw new Error('invalid member id');
  return `member:${memberId}:status`;
}

export function memberFeesKey(memberId: string): string {
  if (!safeMemberId(memberId)) throw new Error('invalid member id');
  return `member:${memberId}:fees`;
}

export function memberEnvelopeKey(memberId: string): string {
  if (!safeMemberId(memberId)) throw new Error('invalid member id');
  return `key_envelope:${memberId}`;
}

export function memberRegularKeyPayloadKey(memberId: string): string {
  if (!safeMemberId(memberId)) throw new Error('invalid member id');
  return `member:${memberId}:regular-key-payload`;
}

export function defaultMemberAutoConfig(now = new Date().toISOString()): MemberAutoConfig {
  return {
    enabled: false,
    mode: 'shadow',
    minTradeXrp: DEFAULT_MIN,
    maxTradeXrp: DEFAULT_MAX,
    regularKey: null,
    regularKeyVerifiedAt: null,
    feeModel: 'prepaid',
    feeBalanceXrp: 0,
    feePct: configuredMemberFeePct(),
    updatedAt: now,
  };
}

function clampTrade(value: unknown, fallback: number): number {
  const n = Number(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(DEFAULT_MAX, Math.max(1, n));
}

export function isMemberRegularKeyVerified(config: Pick<MemberAutoConfig, 'regularKey' | 'regularKeyVerifiedAt'>): boolean {
  return typeof config.regularKeyVerifiedAt === 'string' && !!config.regularKeyVerifiedAt && !!config.regularKey;
}

export function canMemberLiveSubmit(
  config: Pick<MemberAutoConfig, 'enabled' | 'mode' | 'regularKey' | 'regularKeyVerifiedAt'>,
  ledgerRegularKey: string | null | undefined,
  signerAddress: string | null | undefined,
): boolean {
  return config.enabled === true
    && config.mode === 'live'
    && isMemberRegularKeyVerified(config)
    && !!signerAddress
    && config.regularKey === signerAddress
    && ledgerRegularKey === signerAddress;
}

export function normalizeMemberAutoConfig(raw: unknown): MemberAutoConfig {
  const base = defaultMemberAutoConfig();
  if (!raw || typeof raw !== 'object') return base;
  const row = raw as Partial<MemberAutoConfig>;
  const minTradeXrp = clampTrade(row.minTradeXrp, base.minTradeXrp);
  const maxTradeXrp = Math.max(minTradeXrp, clampTrade(row.maxTradeXrp, base.maxTradeXrp));
  const verified = typeof row.regularKeyVerifiedAt === 'string' && !!row.regularKeyVerifiedAt;
  return {
    enabled: row.enabled === true && verified,
    mode: row.mode === 'live' && verified ? 'live' : 'shadow',
    minTradeXrp,
    maxTradeXrp,
    regularKey: typeof row.regularKey === 'string' && row.regularKey ? row.regularKey : null,
    regularKeyVerifiedAt: verified ? String(row.regularKeyVerifiedAt) : null,
    feeModel: 'prepaid',
    feeBalanceXrp: Number.isFinite(Number(row.feeBalanceXrp)) ? Math.max(0, Number(row.feeBalanceXrp)) : 0,
    feePct: resolveMemberFeePct(row.feePct),
    updatedAt: typeof row.updatedAt === 'string' ? row.updatedAt : base.updatedAt,
  };
}

export async function loadMemberAutoConfig(memberId: string): Promise<MemberAutoConfig> {
  const saved = await getTrading(memberConfigKey(memberId), null);
  if (!saved) {
    const created = defaultMemberAutoConfig();
    await setTrading(memberConfigKey(memberId), created);
    await setTrading(memberPositionsKey(memberId), []);
    await setTrading(memberStatusKey(memberId), {
      enabled: false,
      mode: 'shadow',
      lastDecision: null,
      at: created.updatedAt,
    } satisfies MemberAutoStatus);
    return created;
  }
  return normalizeMemberAutoConfig(saved);
}

export async function peekMemberAutoConfig(memberId: string): Promise<MemberAutoConfig | null> {
  const saved = await getTrading(memberConfigKey(memberId), null);
  if (!saved) return null;
  return normalizeMemberAutoConfig(saved);
}

export async function saveMemberAutoConfig(memberId: string, next: MemberAutoConfig): Promise<MemberAutoConfig> {
  const saved = normalizeMemberAutoConfig({ ...next, updatedAt: new Date().toISOString(), feePct: resolveMemberFeePct(next.feePct) });
  await setTrading(memberConfigKey(memberId), saved);
  const previous = await getTrading(memberStatusKey(memberId), null);
  await setTrading(memberStatusKey(memberId), {
    enabled: saved.enabled,
    mode: saved.mode,
    lastDecision: saved.enabled ? (saved.mode === 'live' ? 'armed-live' : 'armed-shadow') : 'disabled',
    at: saved.updatedAt,
    plannedEntry: previous && typeof previous === 'object' ? previous.plannedEntry ?? null : null,
    submitted: previous && typeof previous === 'object' ? previous.submitted === true : false,
    scanCount: previous && typeof previous === 'object' ? Number(previous.scanCount || 0) : 0,
    notes: previous && typeof previous === 'object' && Array.isArray(previous.notes) ? previous.notes : [],
  } satisfies MemberAutoStatus);
  return saved;
}

export async function loadMemberPositions(memberId: string): Promise<unknown[]> {
  const saved = await getTrading(memberPositionsKey(memberId), []);
  return Array.isArray(saved) ? saved : [];
}

export async function saveMemberScanState(
  memberId: string,
  positions: unknown[],
  status: MemberAutoStatus,
): Promise<void> {
  await setTrading(memberPositionsKey(memberId), positions);
  await setTrading(memberStatusKey(memberId), status);
}

export async function loadMemberStatus(memberId: string): Promise<MemberAutoStatus> {
  const saved = await getTrading(memberStatusKey(memberId), null);
  if (saved && typeof saved === 'object') {
    return {
      enabled: saved.enabled === true,
      mode: saved.mode === 'live' ? 'live' : 'shadow',
      lastDecision: typeof saved.lastDecision === 'string' ? saved.lastDecision : null,
      at: typeof saved.at === 'string' ? saved.at : null,
      plannedEntry: typeof saved.plannedEntry === 'string' ? saved.plannedEntry : null,
      submitted: saved.submitted === true,
      scanCount: Number.isFinite(Number(saved.scanCount)) ? Number(saved.scanCount) : 0,
      notes: Array.isArray(saved.notes) ? saved.notes.map(String) : [],
    };
  }
  return { enabled: false, mode: 'shadow', lastDecision: null, at: null };
}

export function publicMemberAutoConfig(config: MemberAutoConfig) {
  return {
    enabled: config.enabled,
    mode: config.mode,
    minTradeXrp: config.minTradeXrp,
    maxTradeXrp: config.maxTradeXrp,
    regularKey: config.regularKey,
    regularKeyVerifiedAt: config.regularKeyVerifiedAt,
    feeModel: config.feeModel,
    feeBalanceXrp: config.feeBalanceXrp,
    feePct: config.feePct,
    updatedAt: config.updatedAt,
  };
}
