import { NextResponse } from 'next/server';
import { getTrading, setTrading } from '@/lib/tradingStore';

const FALLBACK = [{ token: 'XAH', amount: '0', issuer: 'rswh1fvy…' }];

export async function GET() {
  const positions = await getTrading('positions', FALLBACK);
  return NextResponse.json(positions);
}

export async function POST(request: Request) {
  const body = await request.json();
  if (Array.isArray(body)) await setTrading('positions', body);
  return NextResponse.json({ ok: true });
}
