import { NextResponse } from 'next/server';
import { getTrading, setTrading } from '@/lib/tradingStore';

const WALLET = 'rNBYkS1ZHSekLLoFHGAvbTtgAaXXi9Fm71';
const KNOWN = ['BEAR','BCHAMP','FUZZY','PHNIX','EVR','XAH','DROP','FARM','PHX','RLUSD','BTC','SOLO','CORE','CSC','VGB','ETH','ELS'];

function isAdmin(request: Request) {
  const auth = request.headers.get('authorization') || '';
  const adminKey = request.headers.get('x-admin-key');
  const serverKey = process.env.ADMIN_API_KEY || process.env.NEXT_PUBLIC_ADMIN_API_KEY;
  return auth === 'Bearer temp-admin-token' || (!!serverKey && (adminKey === serverKey || auth === 'Bearer ' + serverKey));
}

function clean(list: unknown) {
  const out: string[] = [];
  const seen = new Set<string>();
  for (const item of Array.isArray(list) ? list : []) {
    const name = String(item || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 12);
    if (!name || seen.has(name)) continue;
    seen.add(name);
    out.push(name);
    if (out.length >= 40) break;
  }
  return out;
}

function decodeCurrency(c: string) {
  if (!c || c.length <= 3) return c;
  try {
    return Buffer.from(c, 'hex').toString('utf8').replace(/\0/g, '').trim() || c;
  } catch {
    return c;
  }
}

async function trustLines() {
  const res = await fetch('https://xrplcluster.com', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ method: 'account_lines', params: [{ account: WALLET, ledger_index: 'validated', limit: 400 }] }),
  });
  const data = await res.json();
  const lines = new Map<string, string>();
  for (const line of data?.result?.lines || []) {
    const token = decodeCurrency(String(line.currency || '')).toUpperCase();
    if (token) lines.set(token, String(line.account || ''));
  }
  return lines;
}

async function catalogFor(enabled: Set<string>) {
  const lines = await trustLines();
  const reasons = await getTrading('scan-reasons', []);
  const scanned = new Set<string>();
  if (Array.isArray(reasons)) {
    for (const row of reasons) {
      const token = String(row?.token || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 12);
      if (token) scanned.add(token);
    }
  }
  const names = [...new Set([...lines.keys(), ...scanned, ...KNOWN, ...enabled])];
  const catalog = names.map((token) => {
    const tradable = lines.has(token);
    const reason = tradable
      ? 'Ready. Trust line is set.'
      : scanned.has(token)
        ? 'No trust line. The bot can see it, but a buy will not go through until Xaman has the line.'
        : 'No trust line, and the bot has not priced this name.';
    return { token, tradable, enabled: tradable && enabled.has(token), reason };
  });
  catalog.sort((a, b) => Number(b.tradable) - Number(a.tradable) || a.token.localeCompare(b.token));
  return { lines, catalog };
}

export async function GET(request: Request) {
  if (!isAdmin(request)) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  try {
    const stored = await getTrading('universe', null);
    const enabled = new Set(clean(stored?.tokens));
    const { catalog } = await catalogFor(enabled);
    const tokens = catalog.filter((row) => row.enabled).map((row) => row.token);
    return NextResponse.json({ tokens, catalog, saved: !!stored?.tokens });
  } catch (e: any) {
    return NextResponse.json({ error: e.message || 'Name search failed' }, { status: 500 });
  }
}

export async function POST(request: Request) {
  if (!isAdmin(request)) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const body = await request.json().catch(() => ({}));
  const asked = clean(body.tokens);
  let picture;
  try {
    picture = await catalogFor(new Set(asked));
  } catch (e: any) {
    return NextResponse.json({ error: e.message || 'Could not check trust lines' }, { status: 500 });
  }
  const tokens = picture.catalog.filter((row) => row.enabled).map((row) => row.token);
  const blocked = picture.catalog.filter((row) => asked.includes(row.token) && !row.tradable).map((row) => ({ token: row.token, reason: row.reason }));
  const row = { tokens, at: new Date().toISOString() };
  const command = {
    type: 'command',
    action: 'set_universe',
    pending: true,
    source: 'desk',
    payload: {
      tokens,
      note: 'Only names with a trust line. Do not buy a name that is not on this list.',
    },
    receivedAt: new Date().toISOString(),
  };
  await setTrading('universe', row);
  await setTrading('prepare-latest', command);
  await setTrading('command-latest', command);
  return NextResponse.json({ ok: true, tokens, catalog: picture.catalog, blocked, saved: true });
}
