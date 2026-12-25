import { getTrading, setTrading } from '@/lib/tradingStore';
import { safeMemberId } from '@/lib/ids';
import { MIN_TRADE_XRP, MAX_TRADE_XRP } from '@/lib/signer/rules';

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
};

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

export function memberEnvelopeKey(memberId: string): string {
  if (!safeMemberId(memberId)) throw new Error('invalid member id');
  return `key_envelope:${memberId}`;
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
    feePct: 0,
    updatedAt: now,
  };
}

function clampTrade(value: unknown, fallback: number): number {
  const n = Number(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(DEFAULT_MAX, Math.max(1, n));
}

export function normalizeMemberAutoConfig(raw: unknown): MemberAutoConfig {
  const base = defaultMemberAutoConfig();
  if (!raw || typeof raw !== 'object') return base;
  const row = raw as Partial<MemberAutoConfig>;
  const minTradeXrp = clampTrade(row.minTradeXrp, base.minTradeXrp);
  const maxTradeXrp = Math.max(minTradeXrp, clampTrade(row.maxTradeXrp, base.maxTradeXrp));
  return {
    enabled: row.enabled === true && typeof row.regularKeyVerifiedAt === 'string' && !!row.regularKeyVerifiedAt,
    mode: 'shadow',
    minTradeXrp,
    maxTradeXrp,
    regularKey: typeof row.regularKey === 'string' && row.regularKey ? row.regularKey : null,
    regularKeyVerifiedAt: typeof row.regularKeyVerifiedAt === 'string' ? row.regularKeyVerifiedAt : null,
    feeModel: 'prepaid',
    feeBalanceXrp: Number.isFinite(Number(row.feeBalanceXrp)) ? Math.max(0, Number(row.feeBalanceXrp)) : 0,
    feePct: 0,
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

export async function saveMemberAutoConfig(memberId: string, next: MemberAutoConfig): Promise<MemberAutoConfig> {
  const saved = normalizeMemberAutoConfig({ ...next, updatedAt: new Date().toISOString(), mode: 'shadow', feePct: 0 });
  await setTrading(memberConfigKey(memberId), saved);
  await setTrading(memberStatusKey(memberId), {
    enabled: saved.enabled,
    mode: saved.mode,
    lastDecision: saved.enabled ? 'armed-shadow' : 'disabled',
    at: saved.updatedAt,
  } satisfies MemberAutoStatus);
  return saved;
}

export async function loadMemberPositions(memberId: string): Promise<unknown[]> {
  const saved = await getTrading(memberPositionsKey(memberId), []);
  return Array.isArray(saved) ? saved : [];
}

export async function loadMemberStatus(memberId: string): Promise<MemberAutoStatus> {
  const saved = await getTrading(memberStatusKey(memberId), null);
  if (saved && typeof saved === 'object') {
    return {
      enabled: saved.enabled === true,
      mode: 'shadow',
      lastDecision: typeof saved.lastDecision === 'string' ? saved.lastDecision : null,
      at: typeof saved.at === 'string' ? saved.at : null,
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
