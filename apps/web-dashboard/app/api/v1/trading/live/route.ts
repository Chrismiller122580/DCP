import { NextResponse } from 'next/server';

const WALLET = 'rNBYkS1ZHSekLLoFHGAvbTtgAaXXi9Fm71';
const XRPL_RPC = 'https://xrplcluster.com/';

async function xrplRequest(command: string, params: any = {}) {
  const res = await fetch(XRPL_RPC, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ method: command, params: [{ ...params, ledger_index: 'validated' }] }),
  });
  if (!res.ok) throw new Error('XRPL request failed');
  const data = await res.json();
  return data.result;
}

export async function GET() {
  try {
    const [info, lines, txs] = await Promise.all([
      xrplRequest('account_info', { account: WALLET }),
      xrplRequest('account_lines', { account: WALLET }),
      xrplRequest('account_tx', { account: WALLET, limit: 15 }),
    ]);

    const balanceDrops = info.account_data.Balance;
    const xrpBalance = (Number(balanceDrops) / 1_000_000).toFixed(2);

    const positions = (lines.lines || [])
      .filter((l: any) => Number(l.balance) !== 0)
      .map((l: any) => ({
        token: l.currency.length > 3 ? Buffer.from(l.currency, 'hex').toString('utf8').replace(/\0/g, '') : l.currency,
        amount: l.balance,
        issuer: l.account,
      }));

    const recentTx = (txs.transactions || []).slice(0, 10).map((t: any) => {
      const tx = t.tx || t;
      return {
        time: new Date((tx.date + 946684800) * 1000).toLocaleTimeString(),
        type: tx.TransactionType,
        detail: tx.TransactionType === 'OfferCreate' ? 'Offer' : tx.TransactionType,
        hash: tx.hash?.slice(0, 8) + '…',
        status: t.meta?.TransactionResult || 'tesSUCCESS',
      };
    });

    return NextResponse.json({
      xrpBalance,
      positions,
      recentTx,
      sequence: info.account_data.Sequence,
    });
  } catch (e: any) {
    return NextResponse.json({ error: e.message }, { status: 500 });
  }
}
