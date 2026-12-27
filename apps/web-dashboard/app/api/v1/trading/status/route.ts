import { NextResponse } from 'next/server';
import { getTrading, setTrading } from '@/lib/tradingStore';
import { isAdmin } from '@/lib/desk/auth';
import { enrichTradingStatus } from '@/lib/tradingStatus';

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

export async function GET(request: Request) {
  if (!isAdmin(request)) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const status = await getTrading('status', FALLBACK);
  return NextResponse.json(await enrichTradingStatus(status as Record<string, unknown>));
}

export async function POST(request: Request) {
  if (!isAdmin(request)) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const body = await request.json();
  const current = await getTrading('status', FALLBACK);
  await setTrading('status', { ...current, ...body });
  return NextResponse.json({ ok: true });
}
