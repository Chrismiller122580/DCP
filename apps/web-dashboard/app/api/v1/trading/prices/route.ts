import { NextResponse } from 'next/server';
import { getTrading, setTrading } from '@/lib/tradingStore';
import { isAdmin } from '@/lib/desk/auth';
import { hasTrustLine } from '@/lib/currency';
import { loadTrustLineIndex } from '@/lib/trustLines';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

async function quote(symbol: string) {
  const res = await fetch('https://api.dexscreener.com/latest/dex/search?q=' + encodeURIComponent(symbol), { cache: 'no-store' });
  if (!res.ok) return null;
  const data = await res.json();
  const pairs = (data?.pairs || []).filter((p: any) => p.chainId === 'xrpl' && String(p.baseToken?.symbol || '').toUpperCase() === symbol && String(p.quoteToken?.symbol || '').toUpperCase() === 'XRP');
  if (!pairs.length) return null;
  const best = pairs.sort((a: any, b: any) => Number(b.volume?.h24 || 0) - Number(a.volume?.h24 || 0))[0];
  const h24 = Number(best.volume?.h24 || 0);
  const h6 = Number(best.volume?.h6 || 0);
  return {
    token: symbol,
    issuer: best.baseToken?.address || best.baseToken?.issuer || undefined,
    move: best.priceChange?.h24 == null ? null : Number(best.priceChange.h24),
    pace: h24 > 0 ? (h6 * 4) / h24 : null,
    pool: best.liquidity?.quote == null ? null : Number(best.liquidity.quote),
    priceXrp: best.priceNative == null ? null : Number(best.priceNative),
    volumeUsd: h24,
  };
}

async function mapPool<T, R>(items: T[], size: number, fn: (item: T) => Promise<R>) {
  const out: R[] = [];
  for (let i = 0; i < items.length; i += size) {
    const chunk = await Promise.all(items.slice(i, i + size).map(fn));
    out.push(...chunk);
  }
  return out;
}

export async function GET(request: Request) {
  if (!isAdmin(request)) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const url = new URL(request.url);
  const minMove = Number(url.searchParams.get('minMove') || '1');
  const minPace = Number(url.searchParams.get('minPace') || '1');
  let lines;
  try {
    lines = await loadTrustLineIndex();
  } catch (e: any) {
    return NextResponse.json({ error: e.message || 'Could not read trust lines' }, { status: 502 });
  }
  const cached = await getTrading('price-board', null);
  const age = cached?.at ? Date.now() - new Date(cached.at).getTime() : Infinity;
  let raw = Array.isArray(cached?.rows) ? cached.rows : null;
  if (!raw || age > 120000) {
    const stored = await getTrading('universe', null);
    const names = [...new Set([...(stored?.research || []), ...(stored?.tokens || [])].map((n: string) => String(n || '').toUpperCase()).filter(Boolean))];
    const quoted = await mapPool(names, 4, async (token) => quote(token).catch(() => null));
    raw = quoted.filter(Boolean);
    await setTrading('price-board', { at: new Date().toISOString(), rows: raw });
  }
  const rows = (raw || []).map((row: any) => {
    const token = String(row.token || '').toUpperCase();
    const tradable = hasTrustLine(lines, token, row.issuer) || hasTrustLine(lines, token);
    const move = row.move == null ? null : Number(row.move);
    const pace = row.pace == null ? null : Number(row.pace);
    const pool = row.pool == null ? null : Number(row.pool);
    const worth = move != null && move >= minMove && move <= 20 && pace != null && pace >= minPace && pool != null && pool >= 5000 && Number(row.volumeUsd) >= 200;
    const suggest = worth && !tradable;
    const price = move == null ? 'No market price' : `${move >= 0 ? '+' : ''}${move.toFixed(1)}% · volume ${pace == null ? '—' : pace.toFixed(1) + 'x'}`;
    const reason = suggest
      ? `Open a trust line in Xaman. ${price}, pool ${Math.round(pool || 0).toLocaleString()} XRP.`
      : tradable ? 'Trust line is set.' : 'No trust line.';
    return { ...row, token, tradable, suggest, price, reason };
  });
  rows.sort((a: any, b: any) => Number(b.suggest) - Number(a.suggest) || Number(b.tradable) - Number(a.tradable) || String(a.token).localeCompare(String(b.token)));
  return NextResponse.json({ rows, suggestions: rows.filter((row: any) => row.suggest) });
}
