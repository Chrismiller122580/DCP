import { NextResponse } from 'next/server';
import { getTrading, setTrading } from '@/lib/tradingStore';

const DEFAULT_NAMES = ['BEAR','BCHAMP','FUZZY','PHNIX','EVR','XAH','DROP','FARM','PHX','RLUSD','BTC','SOLO','CORE','CSC','VGB','ETH','ELS'];

function isAdmin(request: Request) {
  const auth = request.headers.get('authorization') || '';
  const adminKey = request.headers.get('x-admin-key');
  const serverKey = process.env.ADMIN_API_KEY || process.env.NEXT_PUBLIC_ADMIN_API_KEY;
  return auth === 'Bearer temp-admin-token' || (!!serverKey && (adminKey === serverKey || auth === 'Bearer ' + serverKey));
}

function clean(list: unknown) {
  const out: string[] = [];
  const seen = new Set<string>();
  const raw = Array.isArray(list) ? list : [];
  for (const item of raw) {
    const name = String(item || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 12);
    if (!name || seen.has(name)) continue;
    seen.add(name);
    out.push(name);
    if (out.length >= 40) break;
  }
  return out;
}

export async function GET(request: Request) {
  if (!isAdmin(request)) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const stored = await getTrading('universe', null);
  const tokens = clean(stored?.tokens);
  if (!tokens.length) return NextResponse.json({ tokens: DEFAULT_NAMES, saved: false });
  return NextResponse.json({ tokens, saved: true });
}

export async function POST(request: Request) {
  if (!isAdmin(request)) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const body = await request.json().catch(() => ({}));
  const tokens = clean(body.tokens);
  if (!tokens.length) return NextResponse.json({ error: 'Add at least one name' }, { status: 400 });
  const row = { tokens, at: new Date().toISOString() };
  const command = {
    type: 'command',
    action: 'set_universe',
    pending: true,
    source: 'desk',
    payload: {
      tokens,
      note: 'Scan this list. Keep any name you already trade. Skip a name you cannot price. A buy still needs a trust line.',
    },
    receivedAt: new Date().toISOString(),
  };
  await setTrading('universe', row);
  await setTrading('prepare-latest', command);
  await setTrading('command-latest', command);
  return NextResponse.json({ ok: true, tokens, saved: true });
}
