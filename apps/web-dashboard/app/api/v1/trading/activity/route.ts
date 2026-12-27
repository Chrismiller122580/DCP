import { NextResponse } from 'next/server';
import { TRADING_WALLET } from '@/lib/signer/rules';
import { decodeCurrency } from '@/lib/currency';
import { isAdmin } from '@/lib/desk/auth';
import { xrplRpc } from '@/lib/xrplRpc';
import { activityMetrics, parseActivityRow, roundXrp } from '@/lib/tradingActivity';

export async function GET(request: Request) {
  if (!isAdmin(request)) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  try {
    const info = await xrplRpc('account_info', { account: TRADING_WALLET, ledger_index: 'validated' });
    const account = (info.account_data || {}) as { Balance?: string; OwnerCount?: number };
    const balance = Number(account.Balance || 0) / 1e6;
    const reserve = 1 + (account.OwnerCount || 0) * 0.2;
    const lines = await xrplRpc('account_lines', { account: TRADING_WALLET, ledger_index: 'validated' });
    const positions = ((lines.lines as Record<string, unknown>[]) || [])
      .filter((l) => Number(l.balance) !== 0)
      .map((l) => ({ token: decodeCurrency(String(l.currency || '')), amount: l.balance, issuer: l.account }));

    const tx = await xrplRpc('account_tx', {
      account: TRADING_WALLET,
      ledger_index_min: -1,
      ledger_index_max: -1,
      limit: 40,
    });

    const rows = ((tx.transactions as Record<string, unknown>[]) || []).map((row) => parseActivityRow(row));

    return NextResponse.json({
      wallet: TRADING_WALLET,
      balance: roundXrp(balance),
      spendable: roundXrp(Math.max(0, balance - reserve)),
      positions,
      transactions: rows,
      metrics: activityMetrics(rows),
    });
  } catch (e: any) {
    return NextResponse.json({ error: e.message || 'ledger failed' }, { status: 500 });
  }
}
