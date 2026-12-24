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

export async function GET(request: Request) {
  if (!isAdmin(request)) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  try {
    const res = await fetch('https://xrplcluster.com', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ method: 'account_lines', params: [{ account: WALLET, ledger_index: 'validated' }] }),
    });
    const data = await res.json();
    const lines = (data?.result?.lines || []).map((l: any) => ({
      token: decodeCurrency(l.currency),
      amount: l.balance,
      issuer: l.account,
    }));
    return NextResponse.json(lines);
  } catch {
    return NextResponse.json([]);
  }
}
