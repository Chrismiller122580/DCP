import { NextResponse } from 'next/server';
import { Client, Wallet, xrpToDrops } from 'xrpl';
import { getTrading, setTrading } from '@/lib/tradingStore';
import { decryptSeed, type KeyEnvelope } from '@/lib/signer/key';
import { TRADING_WALLET } from '@/lib/signer/rules';
import { isAdmin, requireAdmin } from '@/lib/desk/auth';
import { loadEffectiveSweepConfig, SWEEP_FLOOR_DEFAULT } from '@/lib/sweepConfig';
import { loadSweepLedgerSnapshot, PROCEEDS_WALLET } from '@/lib/sweepLedger';

const MIN_SWEEP = 5;

function nyDay() {
  return new Date().toLocaleDateString('en-CA', { timeZone: 'America/New_York' });
}

export async function GET(request: Request) {
  if (!isAdmin(request)) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  try {
    const cfg = await loadEffectiveSweepConfig();
    const snapshot = await loadSweepLedgerSnapshot();
    const choice = await getTrading('proceeds-choice', null);
    return NextResponse.json({
      ...cfg,
      proceeds: PROCEEDS_WALLET,
      proceedsBalance: snapshot.proceedsBalance,
      sweptTotal: snapshot.sweptTotal,
      lastSweep: snapshot.lastSweep,
      proceedsChoice: choice,
      stale: snapshot.stale || undefined,
      warning: snapshot.error || undefined,
    });
  } catch (e: any) {
    const cfg = await loadEffectiveSweepConfig().catch(() => ({
      pct: 50,
      floor: SWEEP_FLOOR_DEFAULT,
      time: '14:00',
      lastDay: null,
    }));
    return NextResponse.json({
      ...cfg,
      proceeds: PROCEEDS_WALLET,
      proceedsBalance: null,
      sweptTotal: 0,
      lastSweep: null,
      proceedsChoice: null,
      stale: true,
      warning: e?.message || 'sweep snapshot unavailable',
    });
  }
}

export async function POST(request: Request) {
  const auth = requireAdmin(request, '/api/v1/trading/sweep', { audit: true });
  if (!auth.ok) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const body = await request.json().catch(() => ({}));
  if (body.action === 'proceeds_choice') {
    const choice = body.choice === 'rollback' ? 'rollback' : 'leave';
    const saved = { choice, amount: Number(body.amount) || 0, at: new Date().toISOString() };
    await setTrading('proceeds-choice', saved);
    return NextResponse.json({
      ok: true,
      choice: saved,
      rollback: choice === 'rollback' ? {
        amount: Number(body.amount) || 0,
        from: PROCEEDS_WALLET,
        to: TRADING_WALLET,
        note: 'The app can only send from the trading wallet. Roll back has to be signed by the proceeds wallet in Xaman.',
      } : null,
    });
  }
  let cfg = await loadEffectiveSweepConfig();
  if (body.pct != null || body.floor != null) {
    const next = { ...cfg, pct: body.pct ?? cfg.pct, floor: body.floor ?? cfg.floor };
    await setTrading('sweep', next);
    return NextResponse.json({ ok: true, ...next });
  }

  if (body.confirm !== 'SWEEP_PROCEEDS') {
    return NextResponse.json({ error: 'confirm must be SWEEP_PROCEEDS' }, { status: 400 });
  }
  if (!body.now && cfg.lastDay === nyDay()) {
    return NextResponse.json({ ok: false, code: 'ALREADY_SWEPT' }, { status: 409 });
  }

  const status = await getTrading('status', {});
  const spendable = Number(status.spendable ?? status.balance ?? 0);
  const floor = Number(cfg.floor ?? SWEEP_FLOOR_DEFAULT);
  const pct = Number(cfg.pct ?? 50);
  const excess = Math.max(0, spendable - floor);
  const amount = Math.floor((excess * pct) / 100 * 100) / 100;
  if (amount < MIN_SWEEP) {
    return NextResponse.json({ ok: false, code: 'BELOW_MINIMUM', amount, excess }, { status: 400 });
  }

  const envelope = await getTrading('key_envelope', null) as KeyEnvelope | null;
  if (!envelope) return NextResponse.json({ ok: false, code: 'KEY_NOT_AUTHORIZED' }, { status: 409 });

  const client = new Client('wss://xrplcluster.com');
  try {
    await client.connect();
    const seed = decryptSeed(envelope);
    const wallet = Wallet.fromSeed(seed);
    const prepared = await client.autofill({
      TransactionType: 'Payment',
      Account: TRADING_WALLET,
      Destination: PROCEEDS_WALLET,
      Amount: xrpToDrops(amount),
    });
    const signed = wallet.sign(prepared);
    const submitted = await client.submitAndWait(signed.tx_blob);
    const meta: any = submitted.result.meta;
    const code = typeof meta === 'object' ? meta.TransactionResult : 'unknown';
    if (code === 'tesSUCCESS') {
      await setTrading('sweep', { ...cfg, lastDay: nyDay(), lastAmount: amount, lastHash: submitted.result.hash });
    }
    return NextResponse.json({ ok: code === 'tesSUCCESS', amount, hash: submitted.result.hash, result: code });
  } catch (e: any) {
    return NextResponse.json({ ok: false, error: e.message || 'sweep failed' }, { status: 500 });
  } finally {
    try { await client.disconnect(); } catch {}
  }
}
