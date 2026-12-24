import { NextResponse } from 'next/server';
import { isAdmin } from '@/lib/desk/auth';

const WALLET = 'rNBYkS1ZHSekLLoFHGAvbTtgAaXXi9Fm71';

function decodeCurrency(c: string) {
  if (!c || c.length <= 3) return c;
  try {
    const hex = c.replace(/0+$/, '');
    return Buffer.from(hex, 'hex').toString('utf8').replace(/\0/g, '') || c;
  } catch { return c; }
}

function classify(tx: any, wallet: string) {
  const type = tx.TransactionType;
  if (type === 'OfferCreate') {
    const gets = tx.TakerGets;
    const pays = tx.TakerPays;
    const sellingXrp = typeof gets === 'string';
    return {
      type: sellingXrp ? 'Buy' : 'Sell',
      token: sellingXrp ? decodeCurrency(pays?.currency) : decodeCurrency(gets?.currency),
      amount: sellingXrp ? (Number(gets) / 1e6).toFixed(2) : (Number(pays) / 1e6).toFixed(2),
    };
  }
  if (type === 'Payment') {
    const amt = tx.Amount;
    const token = typeof amt === 'string' ? 'XRP' : decodeCurrency(amt?.currency);
    const amount = typeof amt === 'string' ? (Number(amt) / 1e6).toFixed(2) : amt?.value;
    const outgoing = tx.Account === wallet;
    return { type: outgoing ? 'Send' : 'Receive', token, amount };
  }
  if (type === 'TrustSet') {
    const lim = tx.LimitAmount || {};
    return { type: 'TrustSet', token: decodeCurrency(lim.currency), amount: lim.value };
  }
  return { type, token: null, amount: null };
}

export async function GET(request: Request) {
  if (!isAdmin(request)) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  try {
    const res = await fetch('https://xrplcluster.com', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ method: 'account_tx', params: [{ account: WALLET, ledger_index_min: -1, ledger_index_max: -1, limit: 40 }] }),
    });
    const data = await res.json();
    const txs = (data?.result?.transactions || []).map((row: any) => {
      const tx = row.tx || row.tx_json || {};
      const meta = row.meta || {};
      const info = classify(tx, WALLET);
      return {
        hash: tx.hash,
        time: tx.date ? new Date((tx.date + 946684800) * 1000).toISOString() : null,
        type: info.type,
        token: info.token,
        amount: info.amount,
        status: meta.TransactionResult === 'tesSUCCESS' ? 'Success' : meta.TransactionResult || '—',
      };
    });
    return NextResponse.json(txs);
  } catch {
    return NextResponse.json([]);
  }
}
