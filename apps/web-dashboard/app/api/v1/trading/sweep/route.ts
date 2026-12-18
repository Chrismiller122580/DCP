import { NextResponse } from 'next/server';
import { Client, Wallet, xrpToDrops } from 'xrpl';
import { getTrading, setTrading } from '@/lib/tradingStore';
import { decryptSeed, type KeyEnvelope } from '@/lib/signer/key';
import { TRADING_WALLET } from '@/lib/signer/rules';

const PROCEEDS = 'rDBKBf4sZ1gfkZ82jzKHzjVhssnEcNcesw';
const FLOOR_DEFAULT = 1000;
const MIN_SWEEP = 5;

function isAdmin(request: Request) {
  const auth = request.headers.get('authorization');
  const adminKey = request.headers.get('x-admin-key');
  const serverKey = process.env.ADMIN_API_KEY || process.env.NEXT_PUBLIC_ADMIN_API_KEY;
  return auth === 'Bearer temp-admin-token' || (serverKey && adminKey === serverKey);
}

function nyDay() {
  return new Date().toLocaleDateString('en-CA', { timeZone: 'America/New_York' });
}

async function proceedsBalance(): Promise<number | null> {
  const client = new Client('wss://xrplcluster.com');
  try {
    await client.connect();
    const info = await client.request({ command: 'account_info', account: PROCEEDS, ledger_index: 'validated' });
    return Number(info.result.account_data.Balance) / 1e6;
  } catch {
    return null;
  } finally {
    try { await client.disconnect(); } catch {}
  }
}


async function sweptFromTrading(): Promise<number> {
  let marker: any;
  let total = 0;
  for (let page = 0; page < 10; page++) {
    const params: any = { account: PROCEEDS, ledger_index_min: -1, ledger_index_max: -1, limit: 200 };
    if (marker) params.marker = marker;
    const res = await fetch('https://xrplcluster.com', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ method: 'account_tx', params: [params] }),
    });
    const result = (await res.json())?.result || {};
    for (const row of result.transactions || []) {
      const tx = row.tx || row.tx_json || {};
      const meta = row.meta || {};
      if (tx.TransactionType !== 'Payment' || meta.TransactionResult !== 'tesSUCCESS') continue;
      if (tx.Account !== TRADING_WALLET || tx.Destination !== PROCEEDS) continue;
      if (typeof tx.Amount !== 'string') continue;
      total += Number(tx.Amount) / 1e6;
    }
    marker = result.marker;
    if (!marker) break;
  }
  return Math.round(total * 1e6) / 1e6;
}

export async function GET(request: Request) {
  if (!isAdmin(request)) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const cfg = await getTrading('sweep', { pct: 50, floor: FLOOR_DEFAULT, time: '14:00', lastDay: null });
  const balance = await proceedsBalance();
  const sweptTotal = await sweptFromTrading();
  const choice = await getTrading('proceeds-choice', null);
  return NextResponse.json({ ...cfg, proceeds: PROCEEDS, proceedsBalance: balance, sweptTotal, proceedsChoice: choice });
}

export async function POST(request: Request) {
  if (!isAdmin(request)) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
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
        from: PROCEEDS,
        to: TRADING_WALLET,
        note: 'The app can only send from the trading wallet. Roll back has to be signed by the proceeds wallet in Xaman.',
      } : null,
    });
  }
  let cfg = await getTrading('sweep', { pct: 50, floor: FLOOR_DEFAULT, time: '14:00', lastDay: null });
  try {
    const prefs = await getTrading('preferences', {});
    if (prefs && prefs.floorXrp != null) cfg = { ...cfg, floor: Number(prefs.floorXrp) };
    if (prefs && prefs.sweepPct != null) cfg = { ...cfg, pct: Number(prefs.sweepPct) };
  } catch {}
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

  const live = await fetch(process.env.NEXT_PUBLIC_APP_URL ? process.env.NEXT_PUBLIC_APP_URL + '/api/v1/trading/status' : 'https://www.directconnectpay.com/api/v1/trading/status', {
    headers: { authorization: 'Bearer temp-admin-token' },
  }).then(r => r.ok ? r.json() : null).catch(() => null);
  const status = live || await getTrading('status', {});
  const spendable = Number(status.spendable ?? status.balance ?? 0);
  const floor = Number(cfg.floor ?? FLOOR_DEFAULT);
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
      Destination: PROCEEDS,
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
