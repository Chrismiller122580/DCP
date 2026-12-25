import { getTrading, setTrading } from '@/lib/tradingStore';
import { safeMemberId } from '@/lib/ids';
import { loadDesk, validWallet } from '@/lib/publicDesk';
import { loadMemberAutoConfig, saveMemberAutoConfig } from '@/lib/memberAuto';
import {
  DEFAULT_MEMBER_FEE_PCT,
  configuredMemberFeePct,
  resolveMemberFeePct,
} from '@/lib/memberFeeRate';

export { DEFAULT_MEMBER_FEE_PCT, configuredMemberFeePct, resolveMemberFeePct };

export type MemberFeeEntry = {
  at: string;
  kind: 'topup' | 'debit';
  xrp: number;
  note: string;
  txHash?: string | null;
  uuid?: string | null;
};

export type MemberFeeLedger = {
  balanceXrp: number;
  feePct: number;
  pendingTopup: { uuid: string; xrp: number; createdAt: string } | null;
  entries: MemberFeeEntry[];
};

export function memberFeesKey(memberId: string): string {
  if (!safeMemberId(memberId)) throw new Error('invalid member id');
  return `member:${memberId}:fees`;
}

export function defaultMemberFeeLedger(): MemberFeeLedger {
  return {
    balanceXrp: 0,
    feePct: configuredMemberFeePct(),
    pendingTopup: null,
    entries: [],
  };
}

export function normalizeMemberFeeLedger(raw: unknown): MemberFeeLedger {
  const base = defaultMemberFeeLedger();
  if (!raw || typeof raw !== 'object') return base;
  const row = raw as Partial<MemberFeeLedger>;
  const pending = row.pendingTopup && typeof row.pendingTopup === 'object'
    ? {
        uuid: String(row.pendingTopup.uuid || ''),
        xrp: Math.max(0, Number(row.pendingTopup.xrp) || 0),
        createdAt: String(row.pendingTopup.createdAt || ''),
      }
    : null;
  return {
    balanceXrp: Number.isFinite(Number(row.balanceXrp)) ? Math.max(0, Number(row.balanceXrp)) : 0,
    feePct: resolveMemberFeePct(row.feePct),
    pendingTopup: pending && pending.uuid && pending.xrp > 0 ? pending : null,
    entries: Array.isArray(row.entries) ? row.entries.filter((entry) => entry && typeof entry === 'object').slice(0, 100) as MemberFeeEntry[] : [],
  };
}

export async function loadMemberFeeLedger(memberId: string): Promise<MemberFeeLedger> {
  const saved = await getTrading(memberFeesKey(memberId), null);
  if (!saved) {
    const created = defaultMemberFeeLedger();
    await setTrading(memberFeesKey(memberId), created);
    return created;
  }
  return normalizeMemberFeeLedger(saved);
}

async function saveMemberFeeLedger(memberId: string, ledger: MemberFeeLedger): Promise<MemberFeeLedger> {
  const saved = normalizeMemberFeeLedger(ledger);
  await setTrading(memberFeesKey(memberId), saved);
  const config = await loadMemberAutoConfig(memberId);
  if (config.feeBalanceXrp !== saved.balanceXrp || config.feePct !== saved.feePct) {
    await saveMemberAutoConfig(memberId, { ...config, feeBalanceXrp: saved.balanceXrp, feePct: saved.feePct });
  }
  return saved;
}

export function quoteMemberTradeFee(tradeXrp: number, feePct = configuredMemberFeePct()): number {
  const pct = resolveMemberFeePct(feePct);
  const size = Number(tradeXrp);
  if (!(size > 0) || pct === 0) return 0;
  return Math.round(size * (pct / 100) * 1_000_000) / 1_000_000;
}

export async function memberFeeQuote(memberId: string, tradeXrp: number) {
  const ledger = await loadMemberFeeLedger(memberId);
  const feeXrp = quoteMemberTradeFee(tradeXrp, ledger.feePct);
  return {
    feePct: ledger.feePct,
    feeXrp,
    balanceXrp: ledger.balanceXrp,
    covered: feeXrp === 0 || ledger.balanceXrp + 1e-12 >= feeXrp,
  };
}

export async function debitMemberTradeFee(memberId: string, tradeXrp: number, note = 'auto-trade fee') {
  const ledger = await loadMemberFeeLedger(memberId);
  const feeXrp = quoteMemberTradeFee(tradeXrp, ledger.feePct);
  if (feeXrp === 0) {
    return { ok: true as const, feeXrp: 0, ledger };
  }
  if (ledger.balanceXrp + 1e-12 < feeXrp) {
    return { ok: false as const, code: 'FEE_BALANCE_LOW', feeXrp, ledger };
  }
  const debitEntry: MemberFeeEntry = { at: new Date().toISOString(), kind: 'debit', xrp: feeXrp, note };
  const next: MemberFeeLedger = {
    ...ledger,
    balanceXrp: Math.round((ledger.balanceXrp - feeXrp) * 1_000_000) / 1_000_000,
    entries: [debitEntry, ...ledger.entries].slice(0, 100),
  };
  return { ok: true as const, feeXrp, ledger: await saveMemberFeeLedger(memberId, next) };
}

export function assertMemberFeeWallet(feeWallet: unknown): string {
  const wallet = String(feeWallet || '').trim();
  if (!validWallet(wallet)) {
    throw new Error('Prepaid fee wallet is not configured.');
  }
  return wallet;
}

export function buildMemberFeeTopupTx(opts: {
  wallet: string;
  feeWallet: string;
  xrp: number;
}): {
  TransactionType: 'Payment';
  Account: string;
  Destination: string;
  Amount: string;
  Memos: { Memo: { MemoData: string } }[];
} {
  const xrp = Number(opts.xrp);
  if (!(xrp >= 1) || xrp > 5000) {
    throw new Error('Enter a prepaid top-up from 1 to 5,000 XRP.');
  }
  if (!validWallet(opts.wallet)) {
    throw new Error('Member wallet is invalid.');
  }
  const feeWallet = assertMemberFeeWallet(opts.feeWallet);
  return {
    TransactionType: 'Payment',
    Account: opts.wallet,
    Destination: feeWallet,
    Amount: String(Math.round(xrp * 1_000_000)),
    Memos: [{ Memo: { MemoData: Buffer.from('DCP prepaid auto-trade fee', 'utf8').toString('hex').toUpperCase() } }],
  };
}

export async function rememberMemberFeeTopup(memberId: string, uuid: string, xrp: number) {
  const ledger = await loadMemberFeeLedger(memberId);
  return saveMemberFeeLedger(memberId, {
    ...ledger,
    pendingTopup: { uuid, xrp, createdAt: new Date().toISOString() },
  });
}

export async function creditMemberFeeTopup(opts: {
  memberId: string;
  wallet: string;
  signedAccount: string | null;
  uuid: string;
  txHash?: string | null;
}) {
  if (!opts.signedAccount || opts.signedAccount !== opts.wallet) {
    return { ok: false as const, code: 'ACCOUNT_MISMATCH', error: 'The signed top-up wallet does not match this desk.' };
  }
  const ledger = await loadMemberFeeLedger(opts.memberId);
  if (!ledger.pendingTopup || ledger.pendingTopup.uuid !== opts.uuid) {
    return { ok: false as const, code: 'TOPUP_NOT_FOUND', error: 'No matching prepaid top-up is waiting.' };
  }
  if (ledger.entries.some((entry) => entry.kind === 'topup' && entry.uuid === opts.uuid)) {
    return { ok: true as const, credited: false, ledger };
  }
  const xrp = ledger.pendingTopup.xrp;
  const topupEntry: MemberFeeEntry = {
    at: new Date().toISOString(),
    kind: 'topup',
    xrp,
    note: 'Xaman prepaid top-up',
    txHash: opts.txHash || null,
    uuid: opts.uuid,
  };
  const next: MemberFeeLedger = {
    ...ledger,
    balanceXrp: Math.round((ledger.balanceXrp + xrp) * 1_000_000) / 1_000_000,
    pendingTopup: null,
    entries: [topupEntry, ...ledger.entries].slice(0, 100),
  };
  return { ok: true as const, credited: true, ledger: await saveMemberFeeLedger(opts.memberId, next) };
}

export async function memberFeeTopupDestination() {
  const saved = await getTrading('public-desk', null);
  if (saved && typeof saved === 'object') {
    return assertMemberFeeWallet((saved as { feeWallet?: unknown }).feeWallet);
  }
  const desk = await loadDesk();
  return assertMemberFeeWallet(desk.feeWallet);
}

export async function setMemberFeePctOverride(memberId: string, feePct: unknown) {
  const ledger = await loadMemberFeeLedger(memberId);
  return saveMemberFeeLedger(memberId, { ...ledger, feePct: resolveMemberFeePct(feePct) });
}
