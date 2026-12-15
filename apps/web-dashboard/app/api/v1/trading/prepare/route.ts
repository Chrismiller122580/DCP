import { NextResponse } from 'next/server';
import { getTrading, setTrading } from '@/lib/tradingStore';

export async function POST(request: Request) {
  const body = await request.json().catch(() => ({}));
  const stored = { ...body, receivedAt: new Date().toISOString(), pending: true };
  await setTrading('prepare-latest', stored);
  return NextResponse.json({ ok: true, stored });
}

export async function GET() {
  const latest = await getTrading('prepare-latest', { pending: false });
  return NextResponse.json(latest);
}
