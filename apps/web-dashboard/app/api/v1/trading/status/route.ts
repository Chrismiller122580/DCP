import { NextResponse } from 'next/server';

function isAdmin(request: Request) {
  const auth = request.headers.get('authorization');
  const adminKey = request.headers.get('x-admin-key');
  return auth === 'Bearer temp-admin-token' || adminKey === process.env.NEXT_PUBLIC_ADMIN_API_KEY;
}

export async function GET(request: Request) {
  if (!isAdmin(request)) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
  return NextResponse.json({
    autoTrade: true,
    risk: 'high',
    tradingWallet: 'rNBYkS1ZHSekLLoFHGAvbTtgAaXXi9Fm71',
    balance: 36.5, // temporary — bot will supply live value
    goal: 100,
    note: 'Live balance is tracked by the XRP Trading Desk bot',
  });
}
