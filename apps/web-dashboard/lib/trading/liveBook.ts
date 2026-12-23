import { getTrading } from '@/lib/tradingStore';
import { executableBidAsk, spreadPct } from '@/lib/desk/market';
import { loadMarket } from '@/lib/desk/rpc';

export const TRADING_WALLET = 'rNBYkS1ZHSekLLoFHGAvbTtgAaXXi9Fm71';
const RPC = 'https://xrplcluster.com';

function decodeCurrency(c: string) {
  if (!c || c.length <= 3) return c;
  try {
    return Buffer.from(c, 'hex').toString('utf8').replace(/\0/g, '').trim() || c;
  } catch {
    return c;
  }
}

async function rpc(method: string, params: Record<string, unknown>) {
  const res = await fetch(RPC, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ method, params: [params] }),
    cache: 'no-store',
  });
  const data = await res.json();
  return data.result || {};
}

function grab(re: RegExp, text: string): number | null {
  const m = text.match(re);
  return m ? Number(m[1]) : null;
}

export type LiveQuote = {
  token: string;
  currency: string;
  issuer: string;
  balance: number;
  bid: number | null;
  ask: number | null;
  spread: number | null;
  poolXrp: number | null;
  move: number | null;
  pace: number | null;
  coverage: number | null;
  fails: string[];
  pass: boolean;
};

export async function quoteUniverse(rules: { min24hMove: number; minVolumePace: number; maxSpreadPct: number; minPoolXrp?: number }): Promise<LiveQuote[]> {
  const [lineRes, reasons, universe] = await Promise.all([
    rpc('account_lines', { account: TRADING_WALLET, ledger_index: 'validated', limit: 400 }),
    getTrading('scan-reasons', []),
    getTrading('universe', null),
  ]);
  const enabled = new Set<string>(((universe?.tokens || []) as string[]).map((t) => String(t).toUpperCase()));
  const reasonBy = new Map<string, string>();
  if (Array.isArray(reasons)) {
    for (const row of reasons) reasonBy.set(String(row?.token || '').toUpperCase(), String(row?.reason || ''));
  }
  const lines = (lineRes.lines || [])
    .map((l: { currency: string; account: string; balance: string }) => ({
      token: decodeCurrency(String(l.currency || '')).toUpperCase(),
      currency: l.currency,
      issuer: l.account,
      balance: Math.abs(Number(l.balance || 0)),
    }))
    .filter((l: { token: string }) => !enabled.size || enabled.has(l.token));

  const quotes = await Promise.all(lines.map(async (line: { token: string; currency: string; issuer: string; balance: number }) => {
    let ask: number | null = null;
    let bid: number | null = null;
    let spread: number | null = null;
    let poolXrp: number | null = null;
    try {
      const market = await loadMarket(line.currency, line.issuer);
      const book = executableBidAsk(market);
      ask = book?.ask ?? null;
      bid = book?.bid ?? null;
      spread = spreadPct(market);
      poolXrp = market.X > 0 ? market.X : null;
    } catch {
      spread = null;
    }
    const text = reasonBy.get(line.token) || '';
    const move = grab(/24h move\s+([+-]?[0-9.]+)%/i, text);
    const pace = grab(/vol pace\s+([0-9.]+)x/i, text);
    const coverage = grab(/coverage\s+([0-9.]+)x/i, text);
    const fails: string[] = [];
    if (move == null) fails.push('no 24h move yet');
    else if (move < rules.min24hMove) fails.push(`24h ${move}% under ${rules.min24hMove}%`);
    else if (move > 20) fails.push(`24h ${move}% over 20%`);
    if (pace == null) fails.push('no volume pace yet');
    else if (pace < rules.minVolumePace) fails.push(`volume ${pace}x under ${rules.minVolumePace}x`);
    if (spread == null) fails.push('no book');
    else if (spread > rules.maxSpreadPct) fails.push(`spread ${spread.toFixed(2)}% over ${rules.maxSpreadPct}%`);
    const minPool = Number.isFinite(rules.minPoolXrp) ? Number(rules.minPoolXrp) : 10000;
    if (poolXrp != null && poolXrp < minPool) fails.push(`pool ${Math.round(poolXrp)} XRP under ${minPool.toLocaleString()}`);
    if (coverage != null && coverage < 2) fails.push(`fees eat it (${coverage}x)`);
    return { ...line, bid, ask, spread, poolXrp, move, pace, coverage, fails, pass: fails.length === 0 };
  }));

  quotes.sort((a, b) => Number(b.pass) - Number(a.pass) || (b.move ?? -100) - (a.move ?? -100));
  return quotes;
}
