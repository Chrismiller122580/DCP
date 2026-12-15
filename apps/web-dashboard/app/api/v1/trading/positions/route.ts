import { NextResponse } from 'next/server';
import { getTrading, setTrading } from '@/lib/tradingStore';

const FALLBACK = [
  { token: 'RLUSD', amount: '55.329', valueXrp: '41.5', pnl: '-1.97', issuer: 'rMxCKbEDwqr76QuheSUMdEGf4B9xJ8m5De' },
];

export async function GET() {
  const positions = await getTrading('positions', FALLBACK);
  return NextResponse.json(positions);
}

export async function POST(request: Request) {
  const body = await request.json();
  if (Array.isArray(body)) await setTrading('positions', body);
  return NextResponse.json({ ok: true });
}
