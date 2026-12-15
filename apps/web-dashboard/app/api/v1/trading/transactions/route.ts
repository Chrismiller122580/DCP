import { NextResponse } from 'next/server';
import { getTrading, setTrading } from '@/lib/tradingStore';

const FALLBACK = [
  { time: '10:23 PM', type: 'OfferCreate', hash: '35A30FC4…', status: 'Success' },
];

export async function GET() {
  const txs = await getTrading('transactions', FALLBACK);
  return NextResponse.json(txs);
}

export async function POST(request: Request) {
  const body = await request.json();
  if (Array.isArray(body)) await setTrading('transactions', body);
  return NextResponse.json({ ok: true });
}
