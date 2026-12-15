import { NextResponse } from 'next/server';
import { getTrading, setTrading } from '@/lib/tradingStore';

const FALLBACK = {
  autoTrade: true,
  risk: 'balanced',
  riskLevel: 3,
  tradingWallet: 'rNBYkS1ZHSekLLoFHGAvbTtgAaXXi9Fm71',
  balance: 1406.856584,
  spendable: 1405.456584,
  netPnl: -0.1777,
  netPnlAfterFees: -0.1777,
  netPnlBeforeFees: 0.0639,
  goal: 20,
  note: 'XAH cleanup done. Reserve 1.4 XRP.',
};

function isAdmin(request: Request) {
  const auth = request.headers.get('authorization');
  const adminKey = request.headers.get('x-admin-key');
  return auth === 'Bearer temp-admin-token' || adminKey === process.env.NEXT_PUBLIC_ADMIN_API_KEY;
}

export async function GET(request: Request) {
  if (!isAdmin(request)) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const status = await getTrading('status', FALLBACK);
  return NextResponse.json(status);
}

export async function POST(request: Request) {
  if (!isAdmin(request)) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const body = await request.json();
  const current = await getTrading('status', FALLBACK);
  await setTrading('status', { ...current, ...body });
  return NextResponse.json({ ok: true });
}
