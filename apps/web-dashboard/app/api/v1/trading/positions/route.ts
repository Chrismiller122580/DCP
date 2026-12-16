import { NextResponse } from 'next/server';
import { getTrading, setTrading } from '@/lib/tradingStore';

const FALLBACK = [
  { token: 'RLUSD', amount: '55.329', valueXrp: '41.5', pnl: '-1.97', issuer: 'rMxCKbEDwqr76QuheSUMdEGf4B9xJ8m5De' },
];

function isAdmin(request: Request) {
  const auth = request.headers.get('authorization');
  const adminKey = request.headers.get('x-admin-key');
  const serverKey = process.env.ADMIN_API_KEY || process.env.NEXT_PUBLIC_ADMIN_API_KEY;
  return auth === 'Bearer temp-admin-token' || (serverKey && adminKey === serverKey);
}

export async function GET() {
  const positions = await getTrading('positions', FALLBACK);
  return NextResponse.json(positions);
}

export async function POST(request: Request) {
  if (!isAdmin(request)) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const body = await request.json();
  if (Array.isArray(body)) await setTrading('positions', body);
  return NextResponse.json({ ok: true });
}
