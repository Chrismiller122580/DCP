import { NextResponse } from 'next/server';
import { getTrading, setTrading } from '@/lib/tradingStore';
import { publishNotification } from '@/lib/publishNotification';
import { isAdmin } from '@/lib/desk/auth';

export async function GET(request: Request) {
  if (!isAdmin(request)) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const items = await getTrading('notifications', []);
  return NextResponse.json(Array.isArray(items) ? items : []);
}

export async function POST(request: Request) {
  if (!isAdmin(request)) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const body = await request.json().catch(() => ({}));
  const title = String(body.title || '').slice(0, 80);
  const text = String(body.body || '').slice(0, 180);
  if (!title) return NextResponse.json({ error: 'title required' }, { status: 400 });
  const result = await publishNotification(title, text, body.endpoint ? String(body.endpoint) : undefined);
  return NextResponse.json({ ok: true, ...result });
}

export async function DELETE(request: Request) {
  if (!isAdmin(request)) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  await setTrading('notifications', []);
  return NextResponse.json({ ok: true });
}
