import { NextResponse } from 'next/server';
import { Client } from 'xrpl';
import { TRADING_WALLET } from '@/lib/signer/rules';
import { decodeCurrency } from '@/lib/currency';

const PROCEEDS = 'rDBKBf4sZ1gfkZ82jzKHzjVhssnEcNcesw';

function isAdmin(request: Request) {
  const auth = request.headers.get('authorization');
  const adminKey = request.headers.get('x-admin-key');
  const serverKey = process.env.ADMIN_API_KEY || process.env.NEXT_PUBLIC_ADMIN_API_KEY;
  return auth === 'Bearer temp-admin-token' || (serverKey && adminKey === serverKey);
}

function asXrp(v: any) {
  if (v == null) return null;
  if (typeof v === 'string') return Number(v) / 1e6;
  if (typeof v === 'object' && v.value != null) return Number(v.value);
  return null;
}

export async function GET(request: Request) {
  if (!isAdmin(request)) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const client = new Client('wss://xrplcluster.com');
  try {
    await client.connect();
    const info = await client.request({ command: 'account_info', account: TRADING_WALLET, ledger_index: 'validated' });
    const balance = Number(info.result.account_data.Balance) / 1e6;
    const reserve = 1 + (info.result.account_data.OwnerCount || 0) * 0.2;
    const lines = await client.request({ command: 'account_lines', account: TRADING_WALLET, ledger_index: 'validated' });
    const positions = (lines.result.lines || [])
      .filter((l: any) => Number(l.balance) !== 0)
      .map((l: any) => ({ token: decodeCurrency(l.currency), amount: l.balance, issuer: l.account }));

    const tx = await client.request({
      command: 'account_tx',
      account: TRADING_WALLET,
      ledger_index_min: -1,
      ledger_index_max: -1,
      limit: 40,
    });

    const rows = (tx.result.transactions || []).map((row: any) => {
      const t = row.tx || row.tx_json || {};
      const meta = row.meta || {};
      const type = t.TransactionType;
      const result = typeof meta === 'object' ? meta.TransactionResult : '';
      const date = t.date ? new Date((t.date + 946684800) * 1000).toISOString() : null;
      let kind = type;
      let token = '';
      let amount: number | null = null;
      if (type === 'OfferCreate') {
        const pays = t.TakerPays;
        const gets = t.TakerGets;
        const buying = typeof pays === 'object';
        kind = buying ? 'Buy' : 'Sell';
        token = decodeCurrency(buying ? pays.currency : (typeof gets === 'object' ? gets.currency : ''));
        amount = buying ? asXrp(gets) : asXrp(pays);
      } else if (type === 'Payment') {
        kind = t.Destination === PROCEEDS ? 'Proceeds' : 'Payment';
        amount = asXrp(t.Amount);
        token = typeof t.Amount === 'object' ? decodeCurrency(t.Amount.currency) : 'XRP';
      } else if (type === 'TrustSet') {
        token = decodeCurrency(t.LimitAmount?.currency || '');
        amount = t.LimitAmount?.value != null ? Number(t.LimitAmount.value) : null;
      }
      return {
        hash: row.hash || t.hash,
        time: date,
        type: kind,
        token,
        amount,
        status: result === 'tesSUCCESS' ? 'Success' : result,
      };
    });

    const buys = rows.filter(r => r.type === 'Buy').length;
    const sells = rows.filter(r => r.type === 'Sell').length;
    const proceeds = rows.filter(r => r.type === 'Proceeds').reduce((s, r) => s + (r.amount || 0), 0);

    return NextResponse.json({
      wallet: TRADING_WALLET,
      balance,
      spendable: Math.max(0, balance - reserve),
      positions,
      transactions: rows,
      metrics: { buys, sells, proceeds, txCount: rows.length },
    });
  } catch (e: any) {
    return NextResponse.json({ error: e.message || 'ledger failed' }, { status: 500 });
  } finally {
    try { await client.disconnect(); } catch {}
  }
}
