import { NextResponse } from 'next/server';
import { Client, Wallet } from 'xrpl';
import { getTrading, setTrading } from '@/lib/tradingStore';
import { loadSwitches } from '@/lib/trading/switches';
import { botRulesFromReasons, decodeCurrency, num as deskNum, scanFails, stricter, type DeskRules } from '@/lib/trading/moreXrp';
import { savedMaxSpreadPct, spreadFailMessage, spreadOverCap } from '@/lib/trading/spreadCap';
import { spreadPct } from '@/lib/desk/market';
import { accountInfo, accountLines, loadMarket } from '@/lib/desk/rpc';
import {
  alreadyHeldForExecute,
  countedHeldPositions,
  executeHeldAmount,
  findStoredHeldRow,
  heldAmountForBuy,
  liveHoldingValueXrp,
  walletLineAmount,
  type ExecuteHeldLine,
  type ExecuteHeldRow,
} from '@/lib/desk/executeHeld';
import type { Market } from '@/lib/desk/types';
import { validate, rejectPayment, TRADING_WALLET, MIN_TRADE_XRP, MAX_TRADE_XRP, type SignRequest, dropsToXrp, offerCreateBuyXrp, validateOfferCreateBuySize } from '@/lib/signer/rules';
import { prisma } from '@/lib/prisma';
import { decryptSeed, type KeyEnvelope } from '@/lib/signer/key';
import { isAdmin, requireAdmin } from '@/lib/desk/auth';
import { alignedCooldownHours, alignedMaxHoldings, LEVEL5, maxOpenSlots } from '@/lib/desk/rules';
import { evaluateSellGuard, sellGuardRejectBody } from '@/lib/desk/sellGuard';
import { normalizeOfferCreateIouAmounts } from '@/lib/xrplIou';
import { spendableXrp } from '@/lib/desk/pnl';

function tokenAmount(field: unknown): { currency: string; issuer: string; value: number } | null {
  if (!field || typeof field !== 'object' || !('value' in field)) return null;
  const row = field as { currency?: string; issuer?: string; value?: string };
  const value = Number(row.value);
  if (!row.currency || !row.issuer || !(value > 0)) return null;
  return { currency: row.currency, issuer: row.issuer, value };
}

async function bestAsk(currency: string, issuer: string): Promise<number | null> {
  const res = await fetch('https://xrplcluster.com', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      method: 'book_offers',
      params: [{ taker_pays: { currency: 'XRP' }, taker_gets: { currency, issuer }, limit: 1 }],
    }),
  });
  const data = await res.json();
  const offer = data?.result?.offers?.[0];
  const xrp = typeof offer?.TakerPays === 'string' ? Number(offer.TakerPays) / 1_000_000 : null;
  const tokens = offer?.TakerGets?.value != null ? Number(offer.TakerGets.value) : null;
  if (!xrp || !tokens) return null;
  return xrp / tokens;
}

async function bestBid(currency: string, issuer: string): Promise<number | null> {
  const res = await fetch('https://xrplcluster.com', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      method: 'book_offers',
      params: [{ taker_gets: { currency: 'XRP' }, taker_pays: { currency, issuer }, limit: 1 }],
    }),
  });
  const data = await res.json();
  const offer = data?.result?.offers?.[0];
  const xrp = typeof offer?.TakerGets === 'string' ? Number(offer.TakerGets) / 1_000_000 : null;
  const tokens = offer?.TakerPays?.value != null ? Number(offer.TakerPays.value) : null;
  if (!xrp || !tokens) return null;
  return xrp / tokens;
}

const ALLOWED = new Set(['OfferCreate', 'TrustSet']);

export async function POST(request: Request) {
  const auth = requireAdmin(request, '/api/v1/trading/execute', { audit: true });
  if (!auth.ok) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  const body = await request.json().catch(() => ({}));
  if (body.type === 'Payment' || body.TransactionType === 'Payment' || body.tx?.TransactionType === 'Payment') {
    return NextResponse.json(rejectPayment(), { status: 400 });
  }

  const txPreview = body.tx;
  const buyXrp = offerCreateBuyXrp(txPreview);
  if (buyXrp != null) {
    const size = validateOfferCreateBuySize(txPreview);
    if (!size.ok) return NextResponse.json({ ok: false, code: size.code, xrp: buyXrp }, { status: 400 });
  }

  const state = await getTrading('signer', { signingEnabled: false, mode: 'auto' });
  const req: SignRequest = {
    kind: body.kind,
    source: body.source,
    mode: body.mode || state.mode || 'auto',
    token: body.token,
    amountXrp: buyXrp != null ? buyXrp : body.amountXrp,
    signingEnabled: state.signingEnabled === true,
  };

  const result = validate(req);
  if (!result.ok) return NextResponse.json(result, { status: 400 });
  if (!state.keyAuthorized) {
    return NextResponse.json({ ok: false, code: 'KEY_NOT_AUTHORIZED' }, { status: 409 });
  }

  const tx = body.tx && body.tx.TransactionType === 'OfferCreate' ? normalizeOfferCreateIouAmounts(body.tx) : body.tx;
  if (!tx || !ALLOWED.has(tx.TransactionType)) {
    return NextResponse.json({ ok: false, code: 'TX_TYPE_FORBIDDEN' }, { status: 400 });
  }
  if (tx.TransactionType === 'OfferCreate') {
    const switches = await loadSwitches();
    if (!switches.bot) return NextResponse.json({ ok: false, code: 'BOT_TRADING_OFF' }, { status: 403 });
  }
  const paysXrp = dropsToXrp(tx.TakerPays);
  const getsToken = tokenAmount(tx.TakerGets);
  const getsXrp = dropsToXrp(tx.TakerGets);
  const paysToken = tokenAmount(tx.TakerPays);
  const positions = await getTrading('positions', []);
  const open = (Array.isArray(positions) ? positions : []).filter((row: { amount?: unknown; status?: string }) => Math.abs(Number(row?.amount)) > 0 && row?.status !== 'closed');
  const nameOf = (currency: string) => String(body.token || decodeCurrency(currency)).toUpperCase();
  const positionFor = (name: string) => open.find((row: { token?: string }) => String(row?.token || '').toUpperCase() === name);
  const markets = new Map<string, Market | null>();
  const marketKey = (currency: string, issuer: string) => `${currency}|${issuer}`;
  const marketFor = async (currency: string, issuer: string): Promise<Market | null> => {
    const key = marketKey(currency, issuer);
    if (markets.has(key)) return markets.get(key) ?? null;
    try {
      const market = await loadMarket(currency, issuer);
      markets.set(key, market);
      return market;
    } catch {
      markets.set(key, null);
      return null;
    }
  };

  if (getsXrp != null && paysToken) {
    const name = nameOf(paysToken.currency);
    const limits = await getTrading('buy-limits', {});
    const live = await getTrading('desk-live', null);
    const maxSpreadPct = savedMaxSpreadPct(limits);
    const deskRules: DeskRules = {
      min24hMove: deskNum(live?.rules?.min24hMove ?? limits?.min24hMove, LEVEL5.entryMoveMinPct),
      minVolumePace: deskNum(live?.rules?.minVolumePace ?? limits?.minVolumePace, 1),
      maxSpreadPct,
    };
    const status = await getTrading('status', {});
    const asOf = status?.as_of ? new Date(status.as_of).getTime() : 0;
    if (!asOf || Date.now() - asOf > 20 * 60 * 1000) {
      return NextResponse.json({ ok: false, code: 'SCAN_STALE', token: name }, { status: 400 });
    }
    const reasons = await getTrading('scan-reasons', []);
    const list = Array.isArray(reasons) ? reasons : [];
    const rules = { ...stricter(deskRules, botRulesFromReasons(list)), maxSpreadPct };
    const carried = body.scan || body.entry || body.quote || null;
    const row = list.find((item: { token?: string; symbol?: string; currency?: string; name?: string }) => {
      const names = [item?.token, item?.symbol, item?.name, item?.currency].filter(Boolean).map((value) => decodeCurrency(String(value)).toUpperCase());
      return names.includes(name);
    }) || carried;
    const fails = scanFails(row || '', rules, { ignoreSpread: true });
    try {
      const liveMarket = await marketFor(paysToken.currency, paysToken.issuer);
      if (!liveMarket) throw new Error('no book');
      const liveSpread = spreadPct(liveMarket);
      if (spreadOverCap(liveSpread, maxSpreadPct)) fails.push(spreadFailMessage(liveSpread, maxSpreadPct));
    } catch {
      fails.push('no book');
    }
    if (fails.length) {
      return NextResponse.json({ ok: false, code: 'RULES_FAILED', token: name, fails }, { status: 400 });
    }
    const dismissed = await getTrading('dismissed-prospects', []);
    const hidden = (Array.isArray(dismissed) ? dismissed : []).some((row: { token?: string; at?: string }) => {
      return String(row?.token || '').toUpperCase() === name && row?.at && Date.now() - new Date(row.at).getTime() < 24 * 60 * 60 * 1000;
    });
    if (hidden) return NextResponse.json({ ok: false, code: 'DISMISSED', token: name }, { status: 400 });
    const storedHeld = (positionFor(name) || findStoredHeldRow(open as ExecuteHeldRow[], name)) as ExecuteHeldRow | null;
    let walletAmount = 0;
    try {
      walletAmount = walletLineAmount(await accountLines() as ExecuteHeldLine[], paysToken.currency, paysToken.issuer);
    } catch {
      walletAmount = 0;
    }
    const heldAmount = heldAmountForBuy({ stored: storedHeld, walletAmount });
    const heldMarket = await marketFor(paysToken.currency, paysToken.issuer);
    const heldValueXrp = liveHoldingValueXrp(heldAmount, heldMarket);
    if (alreadyHeldForExecute({ amount: heldAmount, liveValueXrp: heldValueXrp })) {
      return NextResponse.json({ ok: false, code: 'ALREADY_HELD', token: name }, { status: 400 });
    }
    if (getsXrp > MAX_TRADE_XRP) {
      return NextResponse.json({ ok: false, code: 'TRADE_TOO_LARGE', token: name, xrp: getsXrp, maxTradeXrp: MAX_TRADE_XRP }, { status: 400 });
    }
    let spendable: number | null = null;
    try {
      const info = await accountInfo();
      spendable = spendableXrp(info.balance, info.ownerCount);
    } catch {
      spendable = null;
    }
    const cap = maxOpenSlots(spendable, limits?.maxHoldings);
    const heldValues = new Map<ExecuteHeldRow, number | null>();
    for (const row of open as ExecuteHeldRow[]) {
      const amount = executeHeldAmount(row);
      const currency = String(row.currency || row.token || '');
      const issuer = String(row.issuer || '');
      const market = currency && issuer ? await marketFor(currency, issuer) : null;
      heldValues.set(row, liveHoldingValueXrp(amount, market));
    }
    const countedOpen = countedHeldPositions(open as ExecuteHeldRow[], (row) => heldValues.get(row) ?? null);
    if (countedOpen.length >= cap) {
      return NextResponse.json({ ok: false, code: 'HOLDINGS_FULL', open: countedOpen.length, cap, spendableXrp: spendable }, { status: 400 });
    }
    const ask = await bestAsk(paysToken.currency, paysToken.issuer);
    const limit = getsXrp / paysToken.value;
    if (!ask || limit > ask * 1.015) {
      return NextResponse.json({ ok: false, code: ask ? 'OVERPAY' : 'NO_ASK', token: name, ask, limit, xrp: getsXrp }, { status: 400 });
    }
  }

  if (paysXrp != null && getsToken) {
    const bid = await bestBid(getsToken.currency, getsToken.issuer);
    const limit = paysXrp / getsToken.value;
    if (!bid || limit > bid * 1.02) {
      const code = bid ? 'PRICE_ABOVE_BOOK' : 'NO_BID';
      await setTrading('signer-rejects', {
        at: new Date().toISOString(),
        code,
        token: body.token || null,
        limit,
        bid,
        xrp: paysXrp,
      });
      return NextResponse.json({ ok: false, code, bid, limit, xrp: paysXrp }, { status: 400 });
    }
    const held = positionFor(nameOf(getsToken.currency)) as { amount?: unknown; cost_basis_xrp?: unknown; stop_loss_price?: unknown } | undefined;
    const bag = Math.abs(Number(held?.amount));
    const cost = Number(held?.cost_basis_xrp);
    const slice = bag > 0 && cost > 0 ? cost * (getsToken.value / bag) : 0;
    const stop = Number(held?.stop_loss_price);
    const sell = evaluateSellGuard({
      proceedsXrp: paysXrp,
      costSliceXrp: slice,
      limitPrice: limit,
      stopLossPrice: stop > 0 ? stop : null,
      body,
    });
    if (!sell.ok) {
      return NextResponse.json(sellGuardRejectBody(nameOf(getsToken.currency), sell, stop > 0 ? stop : null), { status: 400 });
    }
  }
  if (tx.Account && tx.Account !== TRADING_WALLET) {
    return NextResponse.json({ ok: false, code: 'ACCOUNT_MISMATCH' }, { status: 400 });
  }

  const envelope = await getTrading('key_envelope', null) as KeyEnvelope | null;
  if (!envelope) return NextResponse.json({ ok: false, code: 'KEY_NOT_AUTHORIZED' }, { status: 409 });

  const client = new Client('wss://xrplcluster.com');
  try {
    await client.connect();
    const seed = decryptSeed(envelope);
    const wallet = Wallet.fromSeed(seed);
    const prepared = await client.autofill({
      ...tx,
      Account: TRADING_WALLET,
    });
    const signed = wallet.sign(prepared);
    const submitted = await client.submitAndWait(signed.tx_blob);
    const meta: any = submitted.result.meta;
    const code = typeof meta === 'object' ? meta.TransactionResult : 'unknown';
    return NextResponse.json({
      ok: code === 'tesSUCCESS',
      hash: submitted.result.hash,
      result: code,
    });
  } catch (e: any) {
    return NextResponse.json({ ok: false, error: e.message || 'submit failed' }, { status: 500 });
  } finally {
    try { await client.disconnect(); } catch {}
  }
}

function num(value: unknown, fallback: number) {
  const n = Number(value);
  return Number.isFinite(n) ? n : fallback;
}

export async function GET(request: Request) {
  if (!isAdmin(request)) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const state = await getTrading('signer', { signingEnabled: false, keyAuthorized: false, mode: 'auto' });
  const limits = await getTrading('buy-limits', {});
  let prefs: any = {};
  try {
    const user = await prisma.user.findUnique({
      where: { email: 'Cortlandblackstone@gmail.com' },
      include: { preferences: true },
    });
    prefs = user?.preferences || {};
  } catch {}
  return NextResponse.json({
    ...(await (async () => { const s = await loadSwitches(); return { botTrading: s.bot, appTrading: s.app }; })()),
    signingEnabled: !!state.signingEnabled,
    keyAuthorized: !!state.keyAuthorized,
    mode: state.mode || 'auto',
    objective: 'more_xrp',
    sellAtLoss: false,
    boundedLossExits: {
      defaultSellAtLoss: false,
      requestFields: ['exitReason', 'exit_reason', 'reason', 'why', 'exitTriggers', 'metadata.exitReason', 'hardCap', 'ageHours'],
      smartTimeStopReasons: ['smart_time_stop', 'time_stop'],
      smartTimeStopMaxLossPct: LEVEL5.timeStopMaxLossPct,
      momentumExitReasons: ['momentum_6h_exit'],
      momentumExitMaxLossPct: LEVEL5.momentumExitMaxLossPct,
      hardCapReasons: ['smart_time_stop_24h_cap', 'time_stop_24h', 'hard_time_stop'],
      stopLossReasons: ['stop_loss', 'stop'],
      stopAndCapMaxLossPct: LEVEL5.stopAndCapMaxLossPct,
      note: 'Pass a reasoned exit on POST /execute. Unreasoned sells below cost stay blocked. Smart time-stop may sell up to 2% below cost. 6h momentum exits may sell up to 4% below cost. 24h hard-cap and stop-loss may sell down to the 5.5% stop plus exit slip, within the existing 11% ceiling. Partial take-profit sells at or above cost pass cleanly.',
    },
    sizeToFit: true,
    sizeNote: 'If 400 XRP fails the 1.25% slippage cap or 2x fee coverage, send a smaller buy between the min and the max. Do not skip the name.',
    minTradeXrp: MIN_TRADE_XRP,
    maxTradeXrp: MAX_TRADE_XRP,
    maxPositionXrp: LEVEL5.maxPositionXrp,
    maxHoldings: alignedMaxHoldings(limits?.maxHoldings),
    maxOpenPositions: LEVEL5.maxOpenPositions,
    maxOpenPositionsFifthSlot: LEVEL5.maxOpenPositionsFifthSlot,
    fifthSlotSpendableXrp: LEVEL5.fifthSlotSpendableXrp,
    stopLossPct: LEVEL5.stopLossPct,
    trailingArmPct: LEVEL5.trailingArmPct,
    trailingTrailPct: LEVEL5.trailingTrailPct,
    breakevenFloorPct: LEVEL5.breakevenFloorPct,
    takeProfitNetPct: LEVEL5.takeProfitNetPct,
    min24hMove: num(limits?.min24hMove, 0),
    minVolumePace: num(limits?.minVolumePace, 1),
    minPoolXrp: num(limits?.minPoolXrp, 5000),
    maxDrawdownPct: num(limits?.maxDrawdownPct, 12),
    maxSpreadPct: savedMaxSpreadPct(limits),
    cooldownHours: alignedCooldownHours(limits?.cooldownHours),
    cooldownAfterStopHours: LEVEL5.cooldownAfterStopHours,
    goalXrp: num(prefs.goalXrp, 51),
    riskLevel: num(prefs.riskLevel, 5),
    sweepPct: num(prefs.sweepPct, 5),
    floorXrp: num(prefs.floorXrp, 3000),
    dailyLossLimitXrp: num(prefs.dailyLossLimitXrp, 8),
    intervalMin: num(prefs.intervalMin, 15),
    settingsUpdatedAt: prefs.updatedAt || limits?.at || null,
  });
}
