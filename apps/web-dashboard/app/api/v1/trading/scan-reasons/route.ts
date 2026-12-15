import { NextResponse } from 'next/server';
import { getTrading, setTrading } from '@/lib/tradingStore';

const FALLBACK: any[] = [];

export async function GET() {
  const reasons = await getTrading('scan-reasons', FALLBACK);
  return NextResponse.json(reasons);
}

export async function POST(request: Request) {
  const body = await request.json();
  if (Array.isArray(body)) await setTrading('scan-reasons', body);
  return NextResponse.json({ ok: true });
}
