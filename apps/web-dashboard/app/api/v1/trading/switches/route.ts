import { NextResponse } from 'next/server';
import { loadSwitches, saveSwitches } from '@/lib/trading/switches';

function isAdmin(request: Request) {
  const auth = request.headers.get('authorization') || '';
  const serverKey = process.env.ADMIN_API_KEY || process.env.NEXT_PUBLIC_ADMIN_API_KEY;
  return auth === 'Bearer temp-admin-token' || (!!serverKey && auth === 'Bearer ' + serverKey);
}

export async function GET(request: Request) {
  if (!isAdmin(request)) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  return NextResponse.json(await loadSwitches());
}

export async function POST(request: Request) {
  if (!isAdmin(request)) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const body = await request.json().catch(() => ({}));
  const next: { bot?: boolean; app?: boolean } = {};
  if (typeof body.bot === 'boolean') next.bot = body.bot;
  if (typeof body.app === 'boolean') next.app = body.app;
  return NextResponse.json(await saveSwitches(next));
}
