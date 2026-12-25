import { getTrading, setTrading } from '@/lib/tradingStore';
import { dismissedSkipReason, isDismissedToken, loadDismissedTokens } from './dismissed';
import { evaluateExit, lockedStops, netUnrealized } from './exits';
import { submitDeskOffer, submitDeskTrustSet } from './executeLive';
import {
  drawdownState,
  evaluateDailyLoss,
  reentryCooldownBlock,
  stopCooldownBlock,
} from './guards';
import { loadLedgerActivity } from './ledger';
import { volPace } from './filters';
import { feeMargin, goalTaper, plannedSize, simBuy, simSell } from './market';
import { resolveDeskMode } from './mode';
import { evaluatePanel, parsePanel } from './panel';
import { feeAwareUnrealized, spendableXrp } from './pnl';
import { attachLedgerEntryTimes, heldSet, normalizeClosed, normalizeOpen } from './positions';
import { dailyRealizedPnl } from './realized';
import { accountInfo, accountLines, fetchUniverseTokens, loadMarket } from './rpc';
import { trustKeySet } from '../currency';
import { LEVEL5, maxOpenSlots } from './rules';
import { formatXrplIouValue } from '../xrplIou';
import { scanUniverse } from './scan';
import { savedMaxSpreadPct } from '@/lib/trading/spreadCap';
import type { ClosedPosition, DeskDecision, DeskEvent, OpenPosition, RealizedFill, ScanRow } from './types';
import { dispatchDeskEvents } from './webhook';

function iso(d = new Date()) {
  return d.toISOString();
}

function fmtTok(x: number) {
  return formatXrplIouValue(x, { roundDown: true });
}

function tokenKey(value: string) {
  return String(value || '').toUpperCase();
}

async function walletValue(balance: number, lines: { currency: string; account: string; balance: string }[]) {
  let tot = balance;
  for (const l of lines) {
    const b = Number(l.balance);
    if (!(b > 0)) continue;
    try {
      const m = await loadMarket(l.currency, l.account);
      tot += simSell(b, m);
    } catch {
      /* unpriced trust line */
    }
  }
  return tot;
}

function applyPeaks(open: OpenPosition[], peaks: Record<string, { peakPriceXrp: number; peakExitValueXrp: number }>) {
  return open.map((p) => {
    const key = p.token.toUpperCase();
    const saved = peaks[key];
    return {
      ...p,
      peakPriceXrp: Math.max(p.peakPriceXrp || p.entryPriceXrp, saved?.peakPriceXrp || 0),
      peakExitValueXrp: Math.max(p.peakExitValueXrp || p.costBasisXrp, saved?.peakExitValueXrp || 0),
    };
  });
}

export async function runDeskCycle(): Promise<DeskDecision> {
  const now = new Date();
  const mode = await resolveDeskMode();
  const notes: string[] = [];
  const events: DeskEvent[] = [];
  let submitted = false;

  const [info, lines, storedPos, storedStatus, prepare, shadowState, dismissed, buyLimits] = await Promise.all([
    accountInfo(),
    accountLines(),
    getTrading('positions', []),
    getTrading('status', {}),
    getTrading('prepare-latest', null),
    getTrading('desk-shadow-state', { peaks: {}, closed: [], dailyLoss: null, equityPeak: 0 }),
    loadDismissedTokens(now.getTime()),
    getTrading('buy-limits', {}),
  ]);
  const maxSpreadPct = savedMaxSpreadPct(buyLimits);

  const spendable = spendableXrp(info.balance, info.ownerCount);
  let open: OpenPosition[] = applyPeaks(normalizeOpen(storedPos), shadowState.peaks || {});
  const closed: ClosedPosition[] = [
    ...normalizeClosed(storedPos),
    ...normalizeClosed(storedStatus?.closed_positions),
    ...((shadowState.closed as ClosedPosition[]) || []),
  ];
  let ledgerFills: RealizedFill[] = [];
  try {
    const ledger = await loadLedgerActivity();
    closed.push(...ledger.sells);
    ledgerFills = ledger.fills;
    open = attachLedgerEntryTimes(open, ledger.lots);
  } catch (e) {
    notes.push('ledger sell check failed: ' + String(e).slice(0, 80));
  }

  const trust = trustKeySet(lines);
  const held = heldSet(open, lines);
  const paceByToken = new Map<string, number>();
  try {
    for (const raw of await fetchUniverseTokens()) {
      const currency = String(raw.currency || '');
      const name = String(raw.name || raw.currency || '').toUpperCase();
      const pace = volPace(raw.vol6hxrp == null ? null : Number(raw.vol6hxrp), Number(raw.vol24hxrp || 0));
      if (pace == null) continue;
      if (name) paceByToken.set(name, pace);
      if (currency) paceByToken.set(tokenKey(currency), pace);
    }
  } catch (e) {
    notes.push('universe volume lookup failed: ' + String(e).slice(0, 80));
  }
  const partialTaken = { ...((shadowState.partialTpTaken as Record<string, boolean>) || {}) };

  const goalTarget = Number(storedStatus?.goal?.target_xrp ?? storedStatus?.goal ?? 0) || null;
  const netPnl = Number(storedStatus?.goal?.net_trading_pnl_xrp ?? storedStatus?.netPnlAfterFees ?? storedStatus?.netPnl);
  const taper = goalTaper(goalTarget, Number.isFinite(netPnl) ? netPnl : null);
  let size = plannedSize(spendable, taper);
  size = Math.min(size, Math.max(0, spendable - LEVEL5.minSpendableBufferXrp));
  size = Math.floor(size * 1e6) / 1e6;

  const globalBlocks: string[] = [];
  const stopCd = stopCooldownBlock(closed, now);
  if (stopCd) globalBlocks.push(stopCd);

  let walletXrp = info.balance;
  try {
    walletXrp = await walletValue(info.balance, lines);
  } catch (e) {
    notes.push('wallet mark failed: ' + String(e).slice(0, 80));
  }
  const dd = drawdownState({ walletXrp, peakXrp: Number(shadowState.equityPeak || 0) });
  if (dd.block) globalBlocks.push(dd.block);
  if (dd.note) notes.push(dd.note);

  const exits = [];
  const nextPeaks: Record<string, { peakPriceXrp: number; peakExitValueXrp: number }> = { ...(shadowState.peaks || {}) };
  let unrealized = 0;
  for (const p of open) {
    try {
      const market = await loadMarket(p.currency, p.issuer);
      const val = simSell(p.qty, market);
      const px = p.qty > 0 ? val / p.qty : 0;
      const net = netUnrealized({ exitValue: val, costBasis: p.costBasisXrp, entryFees: p.entryFeesAllocatedXrp });
      unrealized += feeAwareUnrealized({ exitValue: val, cost: p.costBasisXrp, entryFees: p.entryFeesAllocatedXrp });
      const paced = {
        ...p,
        partialTakeProfitTaken: p.partialTakeProfitTaken === true || partialTaken[p.token.toUpperCase()] === true,
      };
      const ev = evaluateExit({
        position: paced,
        livePrice: px,
        liveExitValue: val,
        netUnrealized: net,
        now,
        volPaceRatio: paceByToken.get(p.token.toUpperCase()) ?? paceByToken.get(tokenKey(p.currency)) ?? null,
      });
      exits.push(ev);
      nextPeaks[p.token.toUpperCase()] = { peakPriceXrp: ev.peakPriceXrp, peakExitValueXrp: val };
      if (ev.exitDue) {
        events.push({ type: 'exit_trigger', at: iso(now), detail: { token: p.token, triggers: ev.exitTriggers, price: px } });
      } else if (ev.nearStop) {
        events.push({ type: 'near_stop', at: iso(now), detail: { token: p.token, price: px, stop: ev.trailingStopPriceXrp ?? ev.stopLossPrice } });
      }
    } catch (e) {
      notes.push(`exit quote failed for ${p.token}: ${String(e).slice(0, 80)}`);
    }
  }

  const realizedToday = dailyRealizedPnl({
    now,
    closed,
    storedPos,
    storedStatus,
    ledgerFills,
  });
  const daily = evaluateDailyLoss({
    now,
    realizedToday,
    unrealized,
    previous: shadowState.dailyLoss || storedStatus?.daily_loss_pause || null,
  });
  notes.push(`daily realized P&L ${realizedToday >= 0 ? '+' : ''}${realizedToday.toFixed(6)} XRP (closed, partial, and ledger sells on the NY day)`);
  if (daily.active) {
    globalBlocks.push('daily loss pause: ' + (daily.message || 'day net P&L at/below the daily loss limit'));
    if (!shadowState.dailyLoss?.active) {
      events.push({ type: 'daily_loss_pause', at: iso(now), detail: { dayNet: daily.dayNetPnlXrp, limit: daily.limitXrp } });
    }
  }
  if (dd.pause && !shadowState.drawdownPaused) {
    events.push({ type: 'drawdown_pause', at: iso(now), detail: { walletXrp, drawdownPct: dd.drawdownPct } });
  }

  if (!info.regularKey && !shadowState.regularKeyMissing) {
    events.push({ type: 'regularkey_alert', at: iso(now), detail: { regularKey: null } });
  }
  if (spendable < LEVEL5.minTradeXrp + LEVEL5.minSpendableBufferXrp && !shadowState.fundingAlerted) {
    events.push({ type: 'funding_alert', at: iso(now), detail: { spendable, balance: info.balance } });
  }
  if (goalTarget && Number.isFinite(netPnl) && netPnl >= goalTarget) {
    globalBlocks.push(`goal reached (net ${netPnl} >= ${goalTarget}): no new entries`);
    if (!shadowState.goalAlerted) {
      events.push({ type: 'goal_alert', at: iso(now), detail: { netPnl, goalTarget } });
    }
  }
  const slotCap = maxOpenSlots(spendable, buyLimits?.maxHoldings);
  if (open.length >= slotCap) {
    globalBlocks.push(`open positions ${open.length} >= max ${slotCap}`);
  }
  if (size < LEVEL5.minTradeXrp) {
    globalBlocks.push(`min trade size: planned ${size.toFixed(2)} XRP < ${LEVEL5.minTradeXrp} XRP`);
  }

  const scanned = await scanUniverse({ held, trust, plannedSize: Math.max(size, LEVEL5.minTradeXrp), dismissed, maxSpreadPct });
  notes.push(...scanned.notes);
  if (dismissed.size) notes.push('dismissed list: ' + [...dismissed].join(', '));

  for (const row of scanned.rows) {
    if (isDismissedToken(row.token, row.currency, dismissed)) {
      row.passed = false;
      if (!row.reason.startsWith('dismissed:')) row.reason = dismissedSkipReason(row.token) + (row.reason ? '; ' + row.reason : '');
      notes.push(dismissedSkipReason(row.token));
      continue;
    }
    if (!row.passed) continue;
    const cd = reentryCooldownBlock(row.token, row.currency, closed, now);
    if (cd) {
      row.passed = false;
      row.reason += '; ' + cd;
    }
    if (globalBlocks.length) {
      row.passed = false;
      row.reason += '; ' + globalBlocks.join('; ');
    }
  }

  if (daily.active) {
    scanned.rows.unshift({
      token: 'DAILY LOSS PAUSE',
      currency: '',
      issuer: '',
      reason: daily.message || 'Daily loss limit hit: new entries paused until NY midnight.',
      passed: false,
      inUniverse: false,
      needsTrustset: null,
      move24hPct: 0,
      poolXrp: 0,
      vol24hXrp: 0,
      volPaceRatio: null,
      spreadPct: null,
      impactPct: null,
      netTpPct: null,
      costPct: null,
      coverageX: null,
      netTpXrp: null,
      sizeXrp: null,
      plannedSizeXrp: null,
      fittedXrp: null,
      fourHourUp: null,
    });
  }

  const plannedEntry = scanned.rows.find((r) => r.passed) || null;

  const panelReq = parsePanel(prepare);
  let panel: Record<string, unknown> | null = null;
  if (panelReq) {
    panel = evaluatePanel({
      req: panelReq,
      openCount: open.length,
      scan: scanned.rows,
      globalBlocks,
      mode,
      maxOpen: slotCap,
    });
    events.push({ type: 'panel_press', at: iso(now), detail: { action: panelReq.action, value: panelReq.value, result: panel.result } });
  }

  if (mode === 'live') {
    const liveResult = await maybeExecuteLive({
      exits,
      open,
      plannedEntry,
      scan: scanned.rows,
      panel,
      panelReq,
    });
    submitted = liveResult.submitted;
    notes.push(...liveResult.notes);
    events.push(...liveResult.events);
    if (liveResult.partialFilledToken) partialTaken[liveResult.partialFilledToken] = true;
  } else {
    notes.push('shadow mode: scan, exits, guards, and sizing ran; no XRPL transactions submitted');
  }

  const decision: DeskDecision = {
    at: iso(now),
    mode,
    profile: LEVEL5.profile,
    scan: scanned.rows,
    exits,
    plannedEntry,
    globalBlocks,
    dailyLoss: daily,
    drawdown: {
      totalWalletValueXrp: round(walletXrp, 6),
      equityPeakXrp: round(dd.peak, 6),
      drawdownPct: round(dd.drawdownPct, 3),
      pausePct: LEVEL5.drawdownPausePct,
      lifted: dd.lifted,
      liftAboveXrp: LEVEL5.drawdownLiftAboveXrp,
    },
    panel,
    events,
    submitted,
    notes,
  };

  const botReasons = await getTrading('scan-reasons', []);
  const parity = buildParity(decision, botReasons, storedPos);
  const log = await getTrading('desk-shadow-log', []);
  const nextLog = [{ at: decision.at, mode, planned: plannedEntry?.token || null, exits: exits.filter((e) => e.exitDue).map((e) => e.token), parity }, ...(Array.isArray(log) ? log : [])].slice(0, 48);

  await setTrading('desk-shadow-latest', { ...decision, parity, spendableXrp: spendable, balanceXrp: info.balance });
  await setTrading('desk-shadow-log', nextLog);
  await setTrading('desk-shadow-state', {
    peaks: nextPeaks,
    closed: shadowState.closed || [],
    dailyLoss: daily,
    partialTpTaken: partialTaken,
    equityPeak: dd.peak,
    drawdownPaused: dd.pause,
    regularKeyMissing: !info.regularKey,
    fundingAlerted: spendable < LEVEL5.minTradeXrp + LEVEL5.minSpendableBufferXrp,
    goalAlerted: !!(goalTarget && Number.isFinite(netPnl) && netPnl >= goalTarget),
    updatedAt: iso(now),
  });
  await setTrading('desk-mode', { mode, at: iso(now), source: process.env.DESK_MODE ? 'env' : 'default-or-store' });

  const hook = await dispatchDeskEvents(mode, events);
  if (hook.skipped) notes.push('webhook: ' + hook.skipped);

  return decision;
}

async function maybeExecuteLive(opts: {
  exits: DeskDecision['exits'];
  open: OpenPosition[];
  plannedEntry: ScanRow | null;
  scan: ScanRow[];
  panel: Record<string, unknown> | null;
  panelReq: ReturnType<typeof parsePanel>;
}): Promise<{ submitted: boolean; notes: string[]; events: DeskEvent[]; partialFilledToken?: string }> {
  const notes: string[] = [];
  const events: DeskEvent[] = [];
  let submitted = false;
  let partialFilledToken: string | undefined;

  const due = opts.exits.find((e) => e.exitDue);
  if (due) {
    const pos = opts.open.find((p) => p.token === due.token);
    if (pos) {
      const slip = due.exitTriggers.includes('take_profit') || due.partialExit ? 0.985 : 0.97;
      const fraction = due.sellFraction > 0 && due.sellFraction < 1 ? due.sellFraction : 1;
      const qty = pos.qty * fraction;
      const xrp = due.liveExitValueXrp * fraction * slip;
      const result = await submitDeskOffer({
        side: 'sell',
        token: pos.token,
        currency: pos.currency,
        issuer: pos.issuer,
        xrp,
        tokens: fmtTok(qty),
        source: 'desk_exit_rule',
        exitReason: due.exitTriggers,
        costBasisXrp: pos.costBasisXrp * fraction,
        qty,
        stopLossPrice: pos.stopLossPrice,
      });
      submitted = submitted || !!result.ok;
      if (result.ok) {
        events.push({ type: 'sell_fill', at: iso(), detail: { token: pos.token, hash: result.hash, why: due.exitTriggers, fraction } });
        if (due.partialExit) partialFilledToken = pos.token.toUpperCase();
      } else {
        events.push({ type: 'execute_error', at: iso(), detail: { token: pos.token, ...result } });
        notes.push(`live exit ${pos.token} rejected: ${result.code || result.error || result.result}`);
      }
    }
    return { submitted, notes, events, partialFilledToken };
  }

  if (opts.panelReq && !(opts.panel?.ok && opts.panel.action === 'buy')) {
    return { submitted, notes, events };
  }
  const named = opts.panel?.ok && opts.panel.action === 'buy' ? String(opts.panel.token || '') : '';
  const target = named
    ? opts.scan.find((row) => row.passed && (row.token === named || row.currency.toUpperCase() === named)) || null
    : opts.plannedEntry;
  if (!target) return { submitted, notes, events };

  if (target.needsTrustset) {
    const ts = await submitDeskTrustSet({ currency: target.currency, issuer: target.issuer, token: target.token });
    submitted = submitted || !!ts.ok;
    if (!ts.ok) {
      events.push({ type: 'execute_error', at: iso(), detail: { token: target.token, step: 'TrustSet', ...ts } });
      notes.push(`TrustSet ${target.token} rejected: ${ts.code || ts.error || ts.result}`);
    } else {
      notes.push(`TrustSet ${target.token} submitted; buy waits for the line`);
    }
    return { submitted, notes, events };
  }

  const size = Number(target.fittedXrp ?? target.sizeXrp ?? 0);
  try {
    const market = await loadMarket(target.currency, target.issuer);
    const quote = simBuy(size, market);
    const ask = market.asks[0]?.price ?? market.spot;
    const minTok = quote.got * (1 - LEVEL5.maxEntrySlippagePct / 100);
    const capPrice = ask * LEVEL5.entryLimitAskCap;
    const tokens = fmtTok(Math.max(minTok, size / capPrice));
    const locks = lockedStops(size / quote.got, feeMargin(market, size).tpGrossPct || LEVEL5.takeProfitNetPct);
    const result = await submitDeskOffer({
      side: 'buy',
      token: target.token,
      currency: target.currency,
      issuer: target.issuer,
      xrp: size,
      tokens,
      source: opts.panelReq ? 'panel_buy' : 'desk_entry',
    });
    submitted = submitted || !!result.ok;
    if (result.ok) {
      events.push({ type: 'buy_fill', at: iso(), detail: { token: target.token, hash: result.hash, size, locks } });
    } else {
      events.push({ type: 'execute_error', at: iso(), detail: { token: target.token, ...result } });
      notes.push(`live buy ${target.token} rejected: ${result.code || result.error || result.result}`);
    }
  } catch (e) {
    events.push({ type: 'execute_error', at: iso(), detail: { token: target.token, error: String(e) } });
    notes.push('live buy failed: ' + String(e).slice(0, 120));
  }
  return { submitted, notes, events };
}

function buildParity(decision: DeskDecision, botReasons: unknown, botPositions: unknown) {
  const botPassed = new Set<string>();
  if (Array.isArray(botReasons)) {
    for (const row of botReasons) {
      if (row?.passed) botPassed.add(String(row.token || '').toUpperCase());
    }
  }
  const dcpPassed = decision.scan.filter((r) => r.passed).map((r) => r.token);
  const botOpen = normalizeOpen(botPositions).map((p) => p.token);
  return {
    dcpPassed,
    botPassed: [...botPassed],
    overlap: dcpPassed.filter((t) => botPassed.has(t)),
    dcpOnly: dcpPassed.filter((t) => !botPassed.has(t)),
    botOnly: [...botPassed].filter((t) => !dcpPassed.includes(t)),
    dcpExitDue: decision.exits.filter((e) => e.exitDue).map((e) => ({ token: e.token, triggers: e.exitTriggers })),
    botOpen,
    plannedEntry: decision.plannedEntry?.token || null,
  };
}

function round(n: number, d: number) {
  const p = 10 ** d;
  return Math.round(n * p) / p;
}
