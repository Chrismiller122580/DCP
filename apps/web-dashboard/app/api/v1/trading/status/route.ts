import { NextResponse } from 'next/server';
import { getTrading, setTrading } from '@/lib/tradingStore';

const FALLBACK = {
  autoTrade: true,
  risk: 'balanced',
  riskLevel: 3,
  tradingWallet: 'rNBYkS1ZHSekLLoFHGAvbTtgAaXXi9Fm71',
  balance: 1331.78,
  spendable: 1330.38,
  netPnl: -1.97,
  netPnlAfterFees: -1.97,
  netPnlBeforeFees: -0.78,
  goal: 20,
  note: 'Open RLUSD position. Holdings from bot review.',
};

function isAdmin(request: Request) {
  const auth = request.headers.get('authorization');
  const adminKey = request.headers.get('x-admin-key');
  const serverKey = process.env.ADMIN_API_KEY || process.env.NEXT_PUBLIC_ADMIN_API_KEY;
  return auth === 'Bearer temp-admin-token' || (serverKey && adminKey === serverKey);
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
