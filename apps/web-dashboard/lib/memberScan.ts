import { loadDesk, type Member } from '@/lib/publicDesk';
import { trustKeySet } from '@/lib/currency';
import { fetchAccountLines } from '@/lib/trustLines';
import { accountSnapshot } from '@/lib/ledgerAccount';
import { scanUniverse } from '@/lib/desk/scan';
import { loadMarket } from '@/lib/desk/rpc';
import { simBuy } from '@/lib/desk/market';
import { spendableXrp } from '@/lib/desk/pnl';
import { LEVEL5 } from '@/lib/desk/rules';
import type { ScanRow } from '@/lib/desk/types';
import {
  canMemberLiveSubmit,
  loadMemberPositions,
  peekMemberAutoConfig,
  saveMemberScanState,
  type MemberAutoConfig,
  type MemberAutoStatus,
} from '@/lib/memberAuto';
import { memberFeeQuote, debitMemberTradeFee } from '@/lib/memberFees';
import { loadMemberPublicKey } from '@/lib/signer/memberKey';
import { formatXrplIouValue } from '@/lib/xrplIou';
import { submitMemberTx } from '@/lib/signer/memberSign';
import type { MemberTx } from '@/lib/signer/memberRules';

export type MemberShadowPosition = {
  token: string;
  currency: string;
  issuer: string;
  qty: number;
  qtyIou: string;
  costBasisXrp: number;
  entryPriceXrp: number;
  entryTime: string;
  shadow: boolean;
  hash?: string | null;
};

export type MemberScanResult = {
  memberId: string;
  skipped: boolean;
  reason?: string;
  mode: 'shadow' | 'live';
  submitted: boolean;
  plannedEntry: string | null;
  scanCount: number;
};

export type MemberScanDeps = {
  members?: Member[];
  scanUniverse?: typeof scanUniverse;
  loadMarket?: typeof loadMarket;
  loadWallet?: (account: string) => Promise<{
    funded: boolean;
    regularKey: string | null;
    balanceXrp: number;
    ownerCount: number;
    lines: { currency: string; account: string; balance: string }[];
  }>;
  submitTx?: typeof submitMemberTx;
  now?: Date;
};

async function defaultLoadWallet(account: string) {
  const [snap, lines] = await Promise.all([
    accountSnapshot(account),
    fetchAccountLines(account),
  ]);
  return { ...snap, lines };
}

function iso(d = new Date()) {
  return d.toISOString();
}

function heldTokens(positions: MemberShadowPosition[], lines: { currency: string; balance: string }[]): Set<string> {
  const held = new Set<string>();
  for (const pos of positions) {
    if (pos.qty > 0) held.add(pos.token.toUpperCase());
  }
  for (const line of lines) {
    if (Math.abs(Number(line.balance)) > 0) held.add(String(line.currency || '').toUpperCase());
  }
  return held;
}

function plannedSize(config: MemberAutoConfig, spendable: number): number {
  const sized = Math.min(config.maxTradeXrp, Math.max(config.minTradeXrp, spendable * (LEVEL5.positionSizePctOfSpendable / 100)));
  return Math.floor(sized * 1e6) / 1e6;
}

export function buildMemberOfferCreate(opts: {
  wallet: string;
  side: 'buy' | 'sell';
  currency: string;
  issuer: string;
  xrp: number;
  tokens: number | string;
}): MemberTx {
  const drops = String(Math.round(opts.xrp * 1_000_000));
  const tokenAmount = { currency: opts.currency, issuer: opts.issuer, value: formatXrplIouValue(opts.tokens) };
  return {
    TransactionType: 'OfferCreate',
    Account: opts.wallet,
    TakerPays: opts.side === 'sell' ? drops : tokenAmount,
    TakerGets: opts.side === 'sell' ? tokenAmount : drops,
    Flags: 131072,
  };
}

export function buildMemberTrustSet(opts: { wallet: string; currency: string; issuer: string }): MemberTx {
  return {
    TransactionType: 'TrustSet',
    Account: opts.wallet,
    LimitAmount: { currency: opts.currency, issuer: opts.issuer, value: formatXrplIouValue('1000000000') },
    Flags: 131072,
  };
}

async function scanOneMember(member: Member, deps: Required<Pick<MemberScanDeps, 'scanUniverse' | 'loadMarket' | 'loadWallet' | 'submitTx'>> & { now: Date }): Promise<MemberScanResult> {
  const config = await peekMemberAutoConfig(member.id);
  if (!config) {
    return { memberId: member.id, skipped: true, reason: 'no-config', mode: 'shadow', submitted: false, plannedEntry: null, scanCount: 0 };
  }
  if (!config.enabled) {
    return { memberId: member.id, skipped: true, reason: 'disabled', mode: config.mode, submitted: false, plannedEntry: null, scanCount: 0 };
  }

  const notes: string[] = [];
  let wallet;
  try {
    wallet = await deps.loadWallet(member.wallet);
  } catch (e) {
    const status: MemberAutoStatus = {
      enabled: true,
      mode: config.mode,
      lastDecision: 'wallet-unavailable',
      at: iso(deps.now),
      plannedEntry: null,
      submitted: false,
      scanCount: 0,
      notes: ['wallet lookup failed: ' + String(e).slice(0, 80)],
    };
    await saveMemberScanState(member.id, await loadMemberPositions(member.id), status);
    return { memberId: member.id, skipped: false, mode: config.mode, submitted: false, plannedEntry: null, scanCount: 0 };
  }

  const stored = await loadMemberPositions(member.id);
  const positions: MemberShadowPosition[] = Array.isArray(stored)
    ? stored.filter((row): row is MemberShadowPosition => !!row && typeof row === 'object') as MemberShadowPosition[]
    : [];
  const trust = trustKeySet(wallet.lines);
  const held = heldTokens(positions, wallet.lines);
  const spendable = spendableXrp(wallet.balanceXrp, wallet.ownerCount);
  const size = plannedSize(config, Math.max(0, spendable - LEVEL5.minSpendableBufferXrp));

  const scanned = await deps.scanUniverse({
    held,
    trust,
    plannedSize: Math.max(size, config.minTradeXrp),
  });
  notes.push(...scanned.notes);
  const planned: ScanRow | null = scanned.rows.find((row) => row.passed) || null;

  let submitted = false;
  let lastDecision = planned ? `shadow-entry:${planned.token}` : 'no-entry';
  const nextPositions = [...positions];

  if (planned && size >= config.minTradeXrp) {
    try {
      const market = await deps.loadMarket(planned.currency, planned.issuer);
      const quote = simBuy(size, market);
      const tokens = formatXrplIouValue(Math.max(quote.got, 0));
      const signer = await loadMemberPublicKey(member.id);
      const live = canMemberLiveSubmit(config, wallet.regularKey, signer.address);
      const fee = await memberFeeQuote(member.id, size);

      if (config.mode === 'live' && !live) {
        lastDecision = 'live-blocked:regular-key';
        notes.push('live submit blocked until on-ledger RegularKey matches this desk signer');
      } else if (live && !fee.covered) {
        lastDecision = 'live-blocked:fee-balance';
        notes.push('prepaid fee balance is too low for this trade');
      } else if (live && planned.needsTrustset) {
        const tx = buildMemberTrustSet({ wallet: member.wallet, currency: planned.currency, issuer: planned.issuer });
        const result = await deps.submitTx({ memberId: member.id, wallet: member.wallet, tx });
        submitted = result.ok && result.submitted;
        lastDecision = submitted ? `live-trustset:${planned.token}` : `live-trustset-failed:${planned.token}`;
        if (!result.ok) notes.push(result.code);
      } else if (live) {
        const tx = buildMemberOfferCreate({
          wallet: member.wallet,
          side: 'buy',
          currency: planned.currency,
          issuer: planned.issuer,
          xrp: size,
          tokens,
        });
        const result = await deps.submitTx({ memberId: member.id, wallet: member.wallet, tx });
        submitted = result.ok && result.submitted;
        lastDecision = submitted ? `live-buy:${planned.token}` : `live-buy-failed:${planned.token}`;
        if (submitted) {
          await debitMemberTradeFee(member.id, size, `auto-trade ${planned.token}`);
          nextPositions.push({
            token: planned.token,
            currency: planned.currency,
            issuer: planned.issuer,
            qty: Number(tokens),
            qtyIou: tokens,
            costBasisXrp: size,
            entryPriceXrp: Number(tokens) > 0 ? size / Number(tokens) : 0,
            entryTime: iso(deps.now),
            shadow: false,
            hash: result.ok ? result.hash || null : null,
          });
        } else if (!result.ok) {
          notes.push(result.code);
        }
      } else {
        lastDecision = `shadow-entry:${planned.token}`;
        notes.push(`shadow mode: would buy ${planned.token} for ${size} XRP / ${tokens} tokens`);
        if (!nextPositions.some((pos) => pos.token.toUpperCase() === planned.token.toUpperCase() && pos.qty > 0)) {
          nextPositions.push({
            token: planned.token,
            currency: planned.currency,
            issuer: planned.issuer,
            qty: Number(tokens),
            qtyIou: tokens,
            costBasisXrp: size,
            entryPriceXrp: Number(tokens) > 0 ? size / Number(tokens) : 0,
            entryTime: iso(deps.now),
            shadow: true,
            hash: null,
          });
        }
      }
    } catch (e) {
      lastDecision = 'quote-failed';
      notes.push('entry quote failed: ' + String(e).slice(0, 100));
    }
  } else if (size < config.minTradeXrp) {
    lastDecision = 'size-too-small';
    notes.push(`planned size ${size} XRP is below min ${config.minTradeXrp}`);
  }

  const status: MemberAutoStatus = {
    enabled: true,
    mode: config.mode,
    lastDecision,
    at: iso(deps.now),
    plannedEntry: planned?.token || null,
    submitted,
    scanCount: scanned.rows.length,
    notes,
  };
  await saveMemberScanState(member.id, nextPositions, status);
  return {
    memberId: member.id,
    skipped: false,
    mode: config.mode,
    submitted,
    plannedEntry: planned?.token || null,
    scanCount: scanned.rows.length,
  };
}

export async function runMemberShadowScan(deps: MemberScanDeps = {}): Promise<{
  at: string;
  members: MemberScanResult[];
}> {
  const now = deps.now || new Date();
  const members = deps.members || (await loadDesk()).members;
  const resolved = {
    scanUniverse: deps.scanUniverse || scanUniverse,
    loadMarket: deps.loadMarket || loadMarket,
    loadWallet: deps.loadWallet || defaultLoadWallet,
    submitTx: deps.submitTx || submitMemberTx,
    now,
  };

  const results: MemberScanResult[] = [];
  for (const member of members) {
    results.push(await scanOneMember(member, resolved));
  }
  return { at: iso(now), members: results };
}
