import { getTrading, setTrading } from '@/lib/tradingStore';
import { submitOffer } from '@/lib/signer/submit';
import { quoteUniverse, type LiveQuote } from '@/lib/trading/liveBook';
import { savedMaxSpreadPct } from '@/lib/trading/spreadCap';
import { loadSwitches } from '@/lib/trading/switches';
import { formatXrplIouValue } from '@/lib/xrplIou';

const STABLES = new Set(['USDC', 'USDT', 'USD', 'CNY']);
const SIZE = [0, 25, 35, 45, 60, 75];

function num(value: unknown, fallback: number) {
  const n = Number(value);
  return Number.isFinite(n) ? n : fallback;
}

function publicQuote(q: LiveQuote) {
  return {
    token: q.token,
    move: q.move,
    pace: q.pace,
    spread: q.spread == null ? null : Math.round(q.spread * 100) / 100,
    poolXrp: q.poolXrp == null ? null : Math.round(q.poolXrp),
    balance: q.balance,
    pass: q.pass,
    fails: q.fails,
  };
}

function botCaps(status: { last_panel_action?: { result?: string } } | null, reasons: { reason?: string }[]) {
  const text = [
    status?.last_panel_action?.result || '',
    ...reasons.map((row) => row?.reason || ''),
  ].join('\n');
  const spreads = [...text.matchAll(/spread[^>\n]{0,40}>\s*([0-9.]+)%/gi)].map((m) => Number(m[1]));
  const vols = [...text.matchAll(/vol pace\s+[0-9.]+x\s*<\s*([0-9.]+)x/gi)].map((m) => Number(m[1]));
  const moves = [...text.matchAll(/outside \+([0-9.]+) to \+([0-9.]+)%/gi)];
  return {
    maxSpreadPct: spreads.length ? Math.min(...spreads) : null,
    minVolumePace: vols.length ? Math.max(...vols) : null,
    min24hMove: moves.length ? Number(moves[0][1]) : null,
  };
}

function clashes(desk: { min24hMove: number; minVolumePace: number; maxSpreadPct: number }, bot: { min24hMove: number | null; minVolumePace: number | null; maxSpreadPct: number | null }) {
  const rows: string[] = [];
  const add = (name: string, left: number, right: number | null, unit: string) => {
    if (right == null || Math.abs(left - right) < 0.05) return;
    rows.push(`${name}: desk ${left}${unit} · bot ${right}${unit}`);
  };
  add('Min move', desk.min24hMove, bot.min24hMove, '%');
  add('Min volume', desk.minVolumePace, bot.minVolumePace, 'x');
  add('Max spread', desk.maxSpreadPct, bot.maxSpreadPct, '%');
  return rows;
}

export async function runAuto(opts: { token?: string; dry?: boolean } = {}) {
  const live = await getTrading('desk-live', null);
  const order = await getTrading('desk-order', null);
  const playback = await getTrading('playback-latest', null);
  const status = await getTrading('status', {});
  const mode = String(live?.mode || playback?.mode || order?.mode || 'auto');
  const limits = await getTrading('buy-limits', null);
  const rules = {
    min24hMove: num(live?.rules?.min24hMove ?? playback?.rules?.min24hMove ?? order?.min24hMove ?? order?.rules?.min24hMove, 3),
    minVolumePace: num(live?.rules?.minVolumePace ?? playback?.rules?.minVolumePace ?? order?.minVolumePace ?? order?.rules?.minVolumePace, 1),
    maxSpreadPct: savedMaxSpreadPct(limits),
    minPoolXrp: num(limits?.minPoolXrp ?? live?.minPoolXrp ?? playback?.minPoolXrp, 10000),
  };
  const risk = num(live?.riskLevel ?? playback?.riskLevel ?? order?.riskLevel, 3);
  const reasons = await getTrading('scan-reasons', []);
  const bot = botCaps(status, Array.isArray(reasons) ? reasons : []);
  const differ = clashes(rules, bot);
  const asOf = status?.as_of ? new Date(status.as_of).getTime() : 0;
  const botAgeMin = asOf ? (Date.now() - asOf) / 60000 : Infinity;
  const checks = {
    botFresh: botAgeMin < 20,
    botAgeMin: Number.isFinite(botAgeMin) ? Math.round(botAgeMin) : null,
    rulesMatch: differ.length === 0,
    clashes: differ,
  };
  const quotes = await quoteUniverse(rules);
  const log = await getTrading('app-trades', { recent: [] });
  const recent = Array.isArray(log?.recent) ? log.recent : [];
  const view = {
    mode,
    rules,
    checks,
    at: new Date().toISOString(),
    quotes: quotes.map(publicQuote),
    last: recent[0] || null,
    bought: false as boolean,
    token: undefined as string | undefined,
    reason: undefined as string | undefined,
    trade: undefined as { token: string; at: string; xrp: number; ok: boolean; hash?: string; result: string } | undefined,
  };

  if (opts.dry) return view;
  const switches = await loadSwitches();
  if (!switches.app) return { ...view, reason: 'App trading is off.' };


  if (!checks.botFresh) return { ...view, reason: 'Bot scan is stale. No buy until it checks in.' };
  if (!checks.rulesMatch) return { ...view, reason: `Desk and bot disagree. ${differ[0]}` };
  if (mode !== 'auto') return { ...view, reason: `Mode is ${mode}. Buys are off.` };

  const asked = opts.token?.toUpperCase();
  const wanted = asked
    ? quotes.find((q) => q.token === asked)
    : quotes.find((q) => q.pass && !STABLES.has(q.token));
  if (!wanted) return { ...view, reason: asked ? 'That name is not on a trust line.' : 'Nothing passed both checks.' };
  if (STABLES.has(wanted.token)) return { ...view, token: wanted.token, reason: 'Stablecoins are not bought.' };
  if (wanted.fails.length) return { ...view, token: wanted.token, reason: wanted.fails[0] };
  if (wanted.balance > 0) return { ...view, token: wanted.token, reason: 'Already holding it.' };

  const maxHoldings = Math.max(1, Math.min(12, Math.round(num(limits?.maxHoldings, 4))));
  const held = quotes.filter((q) => q.balance > 0 && !STABLES.has(q.token)).length;
  if (held >= maxHoldings) return { ...view, token: wanted.token, reason: `${held} of ${maxHoldings} holdings are open.` };

  const now = Date.now();
  const dayBuys = recent.filter((r: { ok?: boolean; at?: string }) => r.ok && r.at && now - new Date(r.at).getTime() < 86400000).length;
  if (dayBuys >= maxHoldings) return { ...view, token: wanted.token, reason: `${maxHoldings} buys already today.` };
  if (recent.some((r: { at?: string }) => r.at && now - new Date(r.at).getTime() < 120000)) {
    return { ...view, token: wanted.token, reason: 'Cooling down.' };
  }
  if (recent.some((r: { token?: string; at?: string }) => r.token === wanted.token && r.at && now - new Date(r.at).getTime() < 6 * 3600 * 1000)) {
    return { ...view, token: wanted.token, reason: 'Already bought this name.' };
  }
  if (!wanted.ask || wanted.ask <= 0) return { ...view, token: wanted.token, reason: 'No ask on the book.' };

  const xrp = SIZE[Math.max(1, Math.min(5, Math.round(risk)))] || 45;
  const tokens = formatXrplIouValue(((xrp / wanted.ask) * 0.985).toFixed(6).replace(/\.?0+$/, ''), { roundDown: true });
  const submit = await submitOffer({
    token: wanted.token,
    currency: wanted.currency,
    issuer: wanted.issuer,
    xrp,
    tokens,
    mode: 'auto',
    source: opts.token ? 'panel_buy' : 'desk_entry',
  });
  const trade = {
    token: wanted.token,
    at: new Date().toISOString(),
    xrp,
    tokens,
    ok: !!submit.ok,
    hash: 'hash' in submit ? submit.hash : undefined,
    result: ('result' in submit && submit.result) || ('code' in submit && submit.code) || ('error' in submit && submit.error) || 'unknown',
  };
  await setTrading('app-trades', { recent: [trade, ...recent].slice(0, 30) });
  return { ...view, token: wanted.token, bought: trade.ok, trade, reason: trade.ok ? 'submitted' : String(trade.result) };
}
