import { NextResponse } from 'next/server';
import { Client, Wallet } from 'xrpl';
import { getTrading } from '@/lib/tradingStore';
import { validate, rejectPayment, TRADING_WALLET, MIN_TRADE_XRP, MAX_TRADE_XRP, type SignRequest } from '@/lib/signer/rules';
import { prisma } from '@/lib/prisma';
import { decryptSeed, type KeyEnvelope } from '@/lib/signer/key';

function isAdmin(request: Request) {
  const auth = request.headers.get('authorization');
  const adminKey = request.headers.get('x-admin-key');
  const serverKey = process.env.ADMIN_API_KEY || process.env.NEXT_PUBLIC_ADMIN_API_KEY;
  return auth === 'Bearer temp-admin-token' || (serverKey && adminKey === serverKey);
}

const ALLOWED = new Set(['OfferCreate', 'TrustSet']);

export async function POST(request: Request) {
  if (!isAdmin(request)) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  const body = await request.json().catch(() => ({}));
  if (body.type === 'Payment' || body.TransactionType === 'Payment' || body.tx?.TransactionType === 'Payment') {
    return NextResponse.json(rejectPayment(), { status: 400 });
  }

  const state = await getTrading('signer', { signingEnabled: false, mode: 'auto' });
  const req: SignRequest = {
    kind: body.kind,
    source: body.source,
    mode: body.mode || state.mode || 'auto',
    token: body.token,
    amountXrp: body.amountXrp,
    signingEnabled: state.signingEnabled === true,
  };

  const result = validate(req);
  if (!result.ok) return NextResponse.json(result, { status: 400 });
  if (!state.keyAuthorized) {
    return NextResponse.json({ ok: false, code: 'KEY_NOT_AUTHORIZED' }, { status: 409 });
  }

  const tx = body.tx;
  if (!tx || !ALLOWED.has(tx.TransactionType)) {
    return NextResponse.json({ ok: false, code: 'TX_TYPE_FORBIDDEN' }, { status: 400 });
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
    signingEnabled: !!state.signingEnabled,
    keyAuthorized: !!state.keyAuthorized,
    mode: state.mode || 'auto',
    minTradeXrp: MIN_TRADE_XRP,
    maxTradeXrp: MAX_TRADE_XRP,
    maxHoldings: num(limits?.maxHoldings, 3),
    min24hMove: num(limits?.min24hMove, 0),
    minVolumePace: num(limits?.minVolumePace, 1),
    minPoolXrp: num(limits?.minPoolXrp, 5000),
    maxDrawdownPct: num(limits?.maxDrawdownPct, 12),
    maxSpreadPct: num(limits?.maxSpreadPct, 2.5),
    cooldownHours: num(limits?.cooldownHours, 3),
    goalXrp: num(prefs.goalXrp, 51),
    riskLevel: num(prefs.riskLevel, 5),
    sweepPct: num(prefs.sweepPct, 5),
    floorXrp: num(prefs.floorXrp, 3000),
    dailyLossLimitXrp: num(prefs.dailyLossLimitXrp, 8),
    intervalMin: num(prefs.intervalMin, 15),
    settingsUpdatedAt: prefs.updatedAt || limits?.at || null,
  });
}
