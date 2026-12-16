import { NextResponse } from 'next/server';
import { getTrading, setTrading } from '@/lib/tradingStore';

function isAdmin(request: Request) {
  const auth = request.headers.get('authorization');
  const adminKey = request.headers.get('x-admin-key');
  const serverKey = process.env.ADMIN_API_KEY || process.env.NEXT_PUBLIC_ADMIN_API_KEY;
  return auth === 'Bearer temp-admin-token' || (serverKey && adminKey === serverKey);
}

export async function POST(request: Request) {
  if (!isAdmin(request)) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const body = await request.json().catch(() => ({}));
  const stored = { ...body, receivedAt: new Date().toISOString(), pending: true };
  await setTrading('prepare-latest', stored);
  return NextResponse.json({ ok: true, stored });
}

export async function GET(request: Request) {
  if (!isAdmin(request)) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const latest = await getTrading('prepare-latest', { pending: false });
  return NextResponse.json(latest);
}
