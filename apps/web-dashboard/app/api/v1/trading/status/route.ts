import { NextResponse } from 'next/server';

export async function GET() {
  return NextResponse.json({
    autoTrade: true,
    risk: 'high',
    tradingWallet: 'rNBYkS1ZHSekLLoFHGAvbTtgAaXXi9Fm71',
    note: 'Live balance is tracked by the XRP Trading Desk bot',
  });
}
