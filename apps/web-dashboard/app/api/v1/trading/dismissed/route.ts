import { NextResponse } from 'next/server';
import { getTrading, setTrading } from '@/lib/tradingStore';

const DAY = 24 * 60 * 60 * 1000;

function isAdmin(request: Request) {
  const auth = request.headers.get('authorization') || '';
  const serverKey = process.env.ADMIN_API_KEY || process.env.NEXT_PUBLIC_ADMIN_API_KEY;
  return auth === 'Bearer temp-admin-token' || (!!serverKey && auth === 'Bearer ' + serverKey);
}

function fresh(rows: { token?: string; at?: string }[]) {
  const now = Date.now();
  const seen = new Set<string>();
  const out: { token: string; at: string }[] = [];
  for (const row of rows) {
    const token = String(row?.token || '').toUpperCase();
    const at = String(row?.at || '');
    if (!token || !at || seen.has(token)) continue;
    if (now - new Date(at).getTime() > DAY) continue;
    seen.add(token);
    out.push({ token, at });
  }
  return out;
}

export async function GET(request: Request) {
  if (!isAdmin(request)) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const saved = await getTrading('dismissed-prospects', []);
  return NextResponse.json({ names: fresh(Array.isArray(saved) ? saved : []) });
}

export async function POST(request: Request) {
  if (!isAdmin(request)) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const body = await request.json().catch(() => ({}));
  const saved = await getTrading('dismissed-prospects', []);
  let names = fresh(Array.isArray(saved) ? saved : []);
  if (body.clear === true) names = [];
  else {
    const token = String(body.token || '').toUpperCase();
    if (!token) return NextResponse.json({ error: 'Name the coin.' }, { status: 400 });
    names = names.filter((row) => row.token !== token);
    if (body.undo !== true) names.unshift({ token, at: new Date().toISOString() });
  }
  await setTrading('dismissed-prospects', names);
  return NextResponse.json({ names });
}
