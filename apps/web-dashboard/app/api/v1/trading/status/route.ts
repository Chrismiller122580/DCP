import { NextResponse } from 'next/server';

let status = {
  autoTrade: true,
  risk: 'balanced',
  riskLevel: 3,
  tradingWallet: 'rNBYkS1ZHSekLLoFHGAvbTtgAaXXi9Fm71',
  balance: 1406.86,
  spendable: 1405.26,
  tradingEquity: 30.66,
  netPnl: 0.02,
  goal: 20,
  note: 'Flat after RLUSD exit. +0.02 of +20 after fees.',
};

function isAdmin(request: Request) {
  const auth = request.headers.get('authorization');
  const adminKey = request.headers.get('x-admin-key');
  return auth === 'Bearer temp-admin-token' || adminKey === process.env.NEXT_PUBLIC_ADMIN_API_KEY;
}

export async function GET(request: Request) {
  if (!isAdmin(request)) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
  return NextResponse.json(status);
}

export async function POST(request: Request) {
  if (!isAdmin(request)) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
  const body = await request.json();
  status = { ...status, ...body };
  return NextResponse.json({ ok: true });
}
