import { loadDesk, type Member } from '@/lib/publicDesk';
import { currenciesMatch, trustKeySet } from '@/lib/currency';
import { fetchAccountLines } from '@/lib/trustLines';
import { accountSnapshot } from '@/lib/ledgerAccount';
import { scanUniverse } from '@/lib/desk/scan';
import { fetchUniverseTokens, loadMarket } from '@/lib/desk/rpc';
import { simBuy, simSell } from '@/lib/desk/market';
import { spendableXrp } from '@/lib/desk/pnl';
import { evaluateExit, lockedStops, netUnrealized } from '@/lib/desk/exits';
import { volPace } from '@/lib/desk/filters';
import { LEVEL5 } from '@/lib/desk/rules';
import type { OpenPosition, ScanRow } from '@/lib/desk/types';
import { randomToken } from '@/lib/ids';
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
  positionId: string;
  token: string;
  currency: string;
  issuer: string;
  qty: number;
  qtyIou: string;
  costBasisXrp: number;
  entryPriceXrp: number;
  entryTime: string;
  peakPriceXrp: number;
  peakExitValueXrp: number;
  trailingArmed: boolean;
  partialTpTaken: boolean;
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
  loadUniverse?: typeof fetchUniverseTokens;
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

function num(value: unknown, fallback = 0) {
  const n = Number(value);
  return Number.isFinite(n) ? n : fallback;
}

export function newMemberPositionId() {
  return randomToken(8);
}

export function normalizeMemberPosition(raw: unknown): MemberShadowPosition | null {
  if (!raw || typeof raw !== 'object') return null;
  const row = raw as Record<string, unknown>;
  const qty = num(row.qty);
  if (!(qty > 0)) return null;
  const token = String(row.token || row.currency || '').toUpperCase();
  const currency = String(row.currency || row.token || '');
  const issuer = String(row.issuer || '');
  const entryPriceXrp = num(row.entryPriceXrp);
  const costBasisXrp = num(row.costBasisXrp);
  if (!token || !currency || !issuer || !(entryPriceXrp > 0) || !(costBasisXrp > 0)) return null;
  const entryTime = typeof row.entryTime === 'string' && row.entryTime ? row.entryTime : iso();
  const peakPriceXrp = Math.max(entryPriceXrp, num(row.peakPriceXrp, entryPriceXrp));
  const peakExitValueXrp = Math.max(costBasisXrp, num(row.peakExitValueXrp, costBasisXrp));
  const qtyIou = formatXrplIouValue(row.qtyIou != null ? String(row.qtyIou) : qty, { roundDown: true });
  return {
    positionId: typeof row.positionId === 'string' && row.positionId ? row.positionId : `${token}:${entryTime}`,
    token,
    currency,
    issuer,
    qty,
    qtyIou,
    costBasisXrp,
    entryPriceXrp,
    entryTime,
    peakPriceXrp,
    peakExitValueXrp,
    trailingArmed: row.trailingArmed === true,
    partialTpTaken: row.partialTpTaken === true || row.partialTakeProfitTaken === true,
    shadow: row.shadow !== false,
    hash: typeof row.hash === 'string' ? row.hash : null,
  };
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

function ledgerTokenQty(
  lines: { currency: string; account: string; balance: string }[],
  currency: string,
  issuer: string,
): number {
  let qty = 0;
  for (const line of lines) {
    if (String(line.account || '') !== issuer) continue;
    if (!currenciesMatch(String(line.currency || ''), currency)) continue;
    qty += Math.max(0, Number(line.balance) || 0);
  }
  return qty;
}

function toOpenPosition(pos: MemberShadowPosition): OpenPosition {
  const locks = lockedStops(pos.entryPriceXrp, LEVEL5.takeProfitNetPct);
  const neededExit = pos.costBasisXrp * (1 + LEVEL5.takeProfitNetPct / 100) + LEVEL5.networkFeeXrp;
  const takeProfitPrice = pos.qty > 0 ? neededExit / pos.qty : locks.takeProfitPrice;
  const timeStopUtc = pos.entryTime
    ? new Date(Date.parse(pos.entryTime) + LEVEL5.timeStopFlatHours * 3600000).toISOString()
    : null;
  return {
    token: pos.token,
    currency: pos.currency,
    issuer: pos.issuer,
    qty: pos.qty,
    entryPriceXrp: pos.entryPriceXrp,
    costBasisXrp: pos.costBasisXrp,
    entryTime: pos.entryTime,
    timeStopUtc,
    stopLossPrice: locks.stopLossPrice,
    takeProfitPrice,
    peakPriceXrp: pos.peakPriceXrp,
    peakExitValueXrp: pos.peakExitValueXrp,
    breakevenActive: pos.trailingArmed,
    entryFeesAllocatedXrp: 0,
    partialTakeProfitTaken: pos.partialTpTaken,
  };
}

function paceMapFromUniverse(tokens: Record<string, unknown>[]): Map<string, number> {
  const paceByToken = new Map<string, number>();
  for (const raw of tokens) {
    const currency = String(raw.currency || '');
    const name = String(raw.name || raw.currency || '').toUpperCase();
    const pace = volPace(raw.vol6hxrp == null ? null : Number(raw.vol6hxrp), Number(raw.vol24hxrp || 0));
    if (pace == null) continue;
    if (name) paceByToken.set(name, pace);
    if (currency) paceByToken.set(currency.toUpperCase(), pace);
  }
  return paceByToken;
}

function openMemberPosition(opts: {
  token: string;
  currency: string;
  issuer: string;
  qty: number;
  qtyIou: string;
  costBasisXrp: number;
  entryTime: string;
  shadow: boolean;
  hash?: string | null;
}): MemberShadowPosition {
  const entryPriceXrp = opts.qty > 0 ? opts.costBasisXrp / opts.qty : 0;
  return {
    positionId: newMemberPositionId(),
    token: opts.token,
    currency: opts.currency,
    issuer: opts.issuer,
    qty: opts.qty,
    qtyIou: opts.qtyIou,
    costBasisXrp: opts.costBasisXrp,
    entryPriceXrp,
    entryTime: opts.entryTime,
    peakPriceXrp: entryPriceXrp,
    peakExitValueXrp: opts.costBasisXrp,
    trailingArmed: false,
    partialTpTaken: false,
    shadow: opts.shadow,
    hash: opts.hash ?? null,
  };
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
  const tokenAmount = {
    currency: opts.currency,
    issuer: opts.issuer,
    value: formatXrplIouValue(opts.tokens, { roundDown: opts.side === 'sell' }),
  };
  return {
    TransactionType: 'OfferCreate',
    Account: opts.wallet,
    TakerPays: opts.side === 'sell' ? drops : tokenAmount,
    TakerGets: opts.side === 'sell' ? tokenAmount : drops,
    Flags: opts.side === 'sell' ? 655360 : 131072,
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

async function scanOneMember(
  member: Member,
  deps: Required<Pick<MemberScanDeps, 'scanUniverse' | 'loadMarket' | 'loadWallet' | 'submitTx' | 'loadUniverse'>> & { now: Date },
): Promise<MemberScanResult> {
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
    ? stored.map(normalizeMemberPosition).filter((row): row is MemberShadowPosition => !!row)
    : [];
  const trust = trustKeySet(wallet.lines);
  const spendable = spendableXrp(wallet.balanceXrp, wallet.ownerCount);
  const size = plannedSize(config, Math.max(0, spendable - LEVEL5.minSpendableBufferXrp));

  let paceByToken = new Map<string, number>();
  if (positions.length) {
    try {
      paceByToken = paceMapFromUniverse(await deps.loadUniverse());
    } catch (e) {
      notes.push('universe volume lookup failed: ' + String(e).slice(0, 80));
    }
  }

  const signer = await loadMemberPublicKey(member.id);
  const live = canMemberLiveSubmit(config, wallet.regularKey, signer.address);
  let submitted = false;
  let lastDecision = 'no-entry';
  const nextPositions: MemberShadowPosition[] = [];

  for (const pos of positions) {
    try {
      const market = await deps.loadMarket(pos.currency, pos.issuer);
      const val = simSell(pos.qty, market);
      const px = pos.qty > 0 ? val / pos.qty : 0;
      const net = netUnrealized({ exitValue: val, costBasis: pos.costBasisXrp, entryFees: 0 });
      const ev = evaluateExit({
        position: toOpenPosition(pos),
        livePrice: px,
        liveExitValue: val,
        netUnrealized: net,
        now: deps.now,
        volPaceRatio: paceByToken.get(pos.token.toUpperCase()) ?? paceByToken.get(pos.currency.toUpperCase()) ?? null,
      });
      const tracked: MemberShadowPosition = {
        ...pos,
        peakPriceXrp: ev.peakPriceXrp,
        peakExitValueXrp: Math.max(pos.peakExitValueXrp, val),
        trailingArmed: ev.trailingArmed,
      };

      if (!ev.exitDue) {
        nextPositions.push(tracked);
        continue;
      }

      const trigger = ev.exitTriggers.find((reason) => reason !== 'partial_take_profit_3pct') || ev.exitTriggers[0] || 'exit';
      const partial = ev.partialExit === true;
      const fraction = partial ? LEVEL5.partialTakeProfitFraction : 1;
      const slip = ev.exitTriggers.includes('take_profit') || partial ? 0.985 : 0.97;
      let sellQty = tracked.qty * fraction;
      if (config.mode === 'live') {
        const heldQty = ledgerTokenQty(wallet.lines, tracked.currency, tracked.issuer);
        sellQty = Math.min(sellQty, heldQty, tracked.qty);
      }
      const tokens = formatXrplIouValue(Math.max(sellQty, 0), { roundDown: true });
      const xrp = Math.max(0, val * fraction * slip);

      if (config.mode === 'live' && !live) {
        lastDecision = 'live-blocked:regular-key';
        notes.push('live exit blocked until on-ledger RegularKey matches this desk signer');
        nextPositions.push(tracked);
        continue;
      }

      if (config.mode === 'live') {
        if (!(Number(tokens) > 0) || !(xrp > 0)) {
          lastDecision = `live-exit-failed:${tracked.token}`;
          notes.push(`live exit ${tracked.token} skipped: no sellable balance`);
          nextPositions.push(tracked);
          continue;
        }
        const tx = buildMemberOfferCreate({
          wallet: member.wallet,
          side: 'sell',
          currency: tracked.currency,
          issuer: tracked.issuer,
          xrp,
          tokens,
        });
        const result = await deps.submitTx({ memberId: member.id, wallet: member.wallet, tx });
        submitted = submitted || (result.ok && result.submitted);
        if (!(result.ok && result.submitted)) {
          lastDecision = `live-exit-failed:${tracked.token}`;
          if (!result.ok) notes.push(result.code);
          nextPositions.push(tracked);
          continue;
        }
        lastDecision = partial ? `live-partial-tp:${tracked.token}` : `live-exit:${tracked.token}:${trigger}`;
      } else {
        lastDecision = partial ? `shadow-partial-tp:${tracked.token}` : `shadow-exit:${tracked.token}:${trigger}`;
        notes.push(
          partial
            ? `shadow mode: would sell 50% of ${tracked.token} at +${LEVEL5.partialTakeProfitNetPct}% net`
            : `shadow mode: would exit ${tracked.token} on ${trigger}`,
        );
      }

      if (partial) {
        const remainQty = Math.max(0, tracked.qty * (1 - fraction));
        const remainCost = Math.max(0, tracked.costBasisXrp * (1 - fraction));
        if (remainQty > 0) {
          nextPositions.push({
            ...tracked,
            qty: remainQty,
            qtyIou: formatXrplIouValue(remainQty, { roundDown: true }),
            costBasisXrp: remainCost,
            partialTpTaken: true,
          });
        }
      }
    } catch (e) {
      notes.push(`exit quote failed for ${pos.token}: ${String(e).slice(0, 80)}`);
      nextPositions.push(pos);
    }
  }

  const scanned = await deps.scanUniverse({
    held: heldTokens(nextPositions, wallet.lines),
    trust,
    plannedSize: Math.max(size, config.minTradeXrp),
  });
  notes.push(...scanned.notes);
  const planned: ScanRow | null = scanned.rows.find((row) => row.passed) || null;
  const alreadyExited = lastDecision.startsWith('shadow-exit:')
    || lastDecision.startsWith('shadow-partial-tp:')
    || lastDecision.startsWith('live-exit:')
    || lastDecision.startsWith('live-partial-tp:')
    || lastDecision.startsWith('live-exit-failed:')
    || lastDecision === 'live-blocked:regular-key';

  if (!alreadyExited && planned && size >= config.minTradeXrp) {
    try {
      const market = await deps.loadMarket(planned.currency, planned.issuer);
      const quote = simBuy(size, market);
      const tokens = formatXrplIouValue(Math.max(quote.got, 0));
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
          nextPositions.push(openMemberPosition({
            token: planned.token,
            currency: planned.currency,
            issuer: planned.issuer,
            qty: Number(tokens),
            qtyIou: tokens,
            costBasisXrp: size,
            entryTime: iso(deps.now),
            shadow: false,
            hash: result.ok ? result.hash || null : null,
          }));
        } else if (!result.ok) {
          notes.push(result.code);
        }
      } else {
        lastDecision = `shadow-entry:${planned.token}`;
        notes.push(`shadow mode: would buy ${planned.token} for ${size} XRP / ${tokens} tokens`);
        if (!nextPositions.some((pos) => pos.token.toUpperCase() === planned.token.toUpperCase() && pos.qty > 0)) {
          nextPositions.push(openMemberPosition({
            token: planned.token,
            currency: planned.currency,
            issuer: planned.issuer,
            qty: Number(tokens),
            qtyIou: tokens,
            costBasisXrp: size,
            entryTime: iso(deps.now),
            shadow: true,
            hash: null,
          }));
        }
      }
    } catch (e) {
      lastDecision = 'quote-failed';
      notes.push('entry quote failed: ' + String(e).slice(0, 100));
    }
  } else if (!alreadyExited && size < config.minTradeXrp) {
    lastDecision = 'size-too-small';
    notes.push(`planned size ${size} XRP is below min ${config.minTradeXrp}`);
  } else if (!alreadyExited && !planned) {
    lastDecision = nextPositions.length ? 'hold' : 'no-entry';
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
    loadUniverse: deps.loadUniverse || fetchUniverseTokens,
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
