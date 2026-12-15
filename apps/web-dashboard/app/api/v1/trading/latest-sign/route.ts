import { NextResponse } from 'next/server';
import { getTrading, setTrading } from '@/lib/tradingStore';

const FALLBACK = { url: null, label: null, expires: null };

export async function GET() {
  const sign = await getTrading('latest-sign', FALLBACK);
  return NextResponse.json(sign);
}

export async function POST(request: Request) {
  const body = await request.json();
  const sign = {
    url: body.url,
    label: body.label || 'Sign in Xaman',
    expires: body.expires,
  };
  await setTrading('latest-sign', sign);
  return NextResponse.json({ ok: true });
}
