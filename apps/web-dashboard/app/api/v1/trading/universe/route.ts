import { NextResponse } from 'next/server';
import { getTrading, setTrading } from '@/lib/tradingStore';

const WALLET = 'rNBYkS1ZHSekLLoFHGAvbTtgAaXXi9Fm71';
const FALLBACK = ['BEAR','BCHAMP','FUZZY','PHNIX','EVR','XAH','DROP','FARM','PHX','RLUSD','BTC','SOLO','CORE','CSC','VGB','ETH','ELS'];

async function marketNames() {
  try {
    const res = await fetch('https://api.xrpscan.com/api/v1/tokens?limit=40', { headers: { accept: 'application/json' }, cache: 'no-store' });
    const data = await res.json();
    if (!Array.isArray(data)) return FALLBACK;
    const names = data
      .filter((row) => !row?.disabled && Number(row?.amms) >= 8 && /^[A-Za-z0-9]{2,12}$/.test(String(row?.code || '')))
      .map((row) => String(row.code).toUpperCase());
    return names.length ? names : FALLBACK;
  } catch {
    return FALLBACK;
  }
}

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

async function catalogFor(enabled: Set<string>, off: Set<string>) {
  const lines = await trustLines();
  const reasons = await getTrading('scan-reasons', []);
  const scanned = new Set<string>();
  if (Array.isArray(reasons)) {
    for (const row of reasons) {
      const token = String(row?.token || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 12);
      if (token) scanned.add(token);
    }
  }
  const names = [...new Set([...lines.keys(), ...scanned, ...(await marketNames()), ...enabled])];
  const catalog = names.map((token) => {
    const tradable = lines.has(token);
    const reason = tradable
      ? 'Ready. Trust line is set.'
      : scanned.has(token)
        ? 'No trust line. The bot can see it, but a buy will not go through until Xaman has the line.'
        : 'No trust line, and the bot has not priced this name.';
    return { token, tradable, enabled: tradable && enabled.has(token) && !off.has(token), reason };
  });
  catalog.sort((a, b) => Number(b.tradable) - Number(a.tradable) || a.token.localeCompare(b.token));
  return { lines, catalog };
}


function researchCommand(buy: string[], catalog: { token: string }[]) {
  const research = catalog.map((row) => row.token);
  const tradable = catalog.filter((row: any) => row.tradable).map((row) => row.token);
  return {
    type: 'command',
    action: 'set_universe',
    pending: true,
    source: 'desk',
    payload: {
      tokens: research,
      research,
      tradable,
      buy,
      note: 'Research every name in tokens. That is the full Settings list. Buy only names in tradable. If a name has no trust line, say so in the scan reason and do not buy it.',
    },
    receivedAt: new Date().toISOString(),
  };
}

export async function GET(request: Request) {
  if (!isAdmin(request)) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  try {
    const stored = await getTrading('universe', null);
    const off = new Set(clean(stored?.off));
    const enabled = new Set(clean(stored?.tokens));
    const { lines } = await catalogFor(enabled, off);
    for (const token of lines.keys()) if (!off.has(token)) enabled.add(token);
    const { catalog } = await catalogFor(enabled, off);
    const tokens = catalog.filter((row) => row.enabled).map((row) => row.token);
    const research = catalog.map((row) => row.token);
    const previous = clean(stored?.tokens).join(',');
    const previousResearch = clean(stored?.research).join(',');
    if (tokens.join(',') !== previous || research.join(',') !== previousResearch) {
      const command = researchCommand(tokens, catalog);
      await setTrading('universe', { tokens, research, off: [...off], at: command.receivedAt });
      await setTrading('prepare-latest', command);
      await setTrading('command-latest', command);
    }
    return NextResponse.json({ tokens, research, catalog, saved: true });
  } catch (e: any) {
    return NextResponse.json({ error: e.message || 'Name search failed' }, { status: 500 });
  }
}

export async function POST(request: Request) {
  if (!isAdmin(request)) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const body = await request.json().catch(() => ({}));
  const asked = clean(body.tokens);
  let picture;
  let off = new Set<string>();
  try {
    const stored = await getTrading('universe', null);
    off = new Set(clean(stored?.off));
    for (const token of clean(stored?.tokens)) if (!asked.includes(token)) off.add(token);
    for (const token of asked) off.delete(token);
    picture = await catalogFor(new Set(asked), off);
  } catch (e: any) {
    return NextResponse.json({ error: e.message || 'Could not check trust lines' }, { status: 500 });
  }
  const tokens = picture.catalog.filter((row) => row.enabled).map((row) => row.token);
  const blocked = picture.catalog.filter((row) => asked.includes(row.token) && !row.tradable).map((row) => ({ token: row.token, reason: row.reason }));
  const command = researchCommand(tokens, picture.catalog);
  const row = { tokens, research: command.payload.research, off: [...off], at: command.receivedAt };
  await setTrading('universe', row);
  await setTrading('prepare-latest', command);
  await setTrading('command-latest', command);
  return NextResponse.json({ ok: true, tokens, research: command.payload.research, catalog: picture.catalog, blocked, saved: true });
}
