import { getTrading, setTrading } from '@/lib/tradingStore';
import { submitOffer } from '@/lib/signer/submit';
import { loadSwitches } from '@/lib/trading/switches';
import { formatXrplIouValue } from '@/lib/xrplIou';

type Position = {
  token?: string;
  amount?: number | string;
  issuer?: string;
  currency?: string;
  status?: string;
  time_stop_utc?: string;
  entry_price_xrp?: number;
  stop_loss_price?: number;
  take_profit_price?: number;
  breakeven_active?: boolean;
  breakeven_trigger_price?: number;
};

async function bestBid(currency: string, issuer: string): Promise<number | null> {
  const res = await fetch('https://xrplcluster.com', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      method: 'book_offers',
      params: [{ taker_gets: { currency: 'XRP' }, taker_pays: { currency, issuer }, limit: 1 }],
    }),
    cache: 'no-store',
  });
  const data = await res.json();
  const offer = data?.result?.offers?.[0];
  const xrp = typeof offer?.TakerGets === 'string' ? Number(offer.TakerGets) / 1_000_000 : null;
  const tokens = offer?.TakerPays?.value != null ? Number(offer.TakerPays.value) : null;
  if (!xrp || !tokens) return null;
  return xrp / tokens;
}

function tokensOf(amount: number) {
  return formatXrplIouValue(amount, { roundDown: true });
}

type BuyRow = { token?: string; ok?: boolean; tokens?: string | number; xrp?: number };
type ExitRow = { token?: string; ok?: boolean; tokens?: string | number; at?: string };

function ownedTokens(token: string, buys: BuyRow[], exits: ExitRow[], entry: number) {
  const name = token.toUpperCase();
  let bought = 0;
  for (const row of buys) {
    if (!row.ok || String(row.token || '').toUpperCase() !== name) continue;
    const recorded = Number(row.tokens);
    if (recorded > 0) bought += recorded;
    else if (Number(row.xrp) > 0 && entry > 0) bought += Number(row.xrp) / entry;
  }
  let sold = 0;
  for (const row of exits) {
    if (!row.ok || String(row.token || '').toUpperCase() !== name) continue;
    const recorded = Number(row.tokens);
    if (recorded > 0) sold += recorded;
  }
  return Math.max(0, bought - sold);
}

export async function watchExits() {
  const switches = await loadSwitches();
  if (!switches.app) return [{ action: 'App trading is off.' }];
  const positions = await getTrading('positions', []);
  const open = (Array.isArray(positions) ? positions : []).filter((p: Position) => Number(p?.amount) > 0 && p?.status !== 'closed');
  const log = await getTrading('app-exits', { recent: [] });
  const recent: ExitRow[] = Array.isArray(log?.recent) ? log.recent : [];
  const buysLog = await getTrading('app-trades', { recent: [] });
  const buys: BuyRow[] = Array.isArray(buysLog?.recent) ? buysLog.recent : [];
  const out: { token?: string; bid: number | null; action: string }[] = [];
  const ready: { position: Position; token: string; amount: number; bid: number; why: string; profit: number }[] = [];

  for (const position of open as Position[]) {
    const token = String(position.token || '');
    const walletAmount = Number(position.amount);
    if (!token || !position.currency || !position.issuer || !(walletAmount > 0)) {
      out.push({ token, bid: null, action: 'missing position details' });
      continue;
    }
    const entry = Number(position.entry_price_xrp);
    const mine = ownedTokens(token, buys, recent, entry);
    if (!(mine > 0)) {
      out.push({ token, bid: null, action: 'bot pick, left alone' });
      continue;
    }
    const amount = Math.min(walletAmount, mine);
    const bid = await bestBid(position.currency, position.issuer);
    const trigger = Number(position.breakeven_trigger_price);
    const armed = position.breakeven_active === true || (!!bid && Number.isFinite(trigger) && bid >= trigger);
    const stop = armed && Number.isFinite(entry) ? entry : Number(position.stop_loss_price);
    const target = Number(position.take_profit_price);
    const timedOut = !!position.time_stop_utc && Date.now() >= new Date(position.time_stop_utc).getTime();
    let why = '';
    if (timedOut) why = 'time stop';
    else if (bid && Number.isFinite(target) && bid >= target) why = 'take profit';
    else if (bid && Number.isFinite(stop) && bid <= stop) why = armed ? 'breakeven stop' : 'stop';
    if (!why) {
      out.push({ token, bid, action: 'holding' });
      continue;
    }
    const now = Date.now();
    if (recent.some((r) => r.token === token && r.at && now - new Date(r.at).getTime() < 120000)) {
      out.push({ token, bid, action: 'cooling down' });
      continue;
    }
    if (!bid) {
      out.push({ token, bid, action: `${why}, but there is no bid` });
      continue;
    }
    const profit = Number.isFinite(entry) && entry > 0 ? (bid - entry) * amount : bid * amount;
    ready.push({ position, token, amount, bid, why, profit });
  }

  ready.sort((a, b) => b.profit - a.profit);
  const pick = ready[0];
  for (const row of ready.slice(1)) {
    out.push({ token: row.token, bid: row.bid, action: `ready, but ${pick?.token} is more profitable` });
  }
  if (pick) {
    const slip = pick.why === 'take profit' ? 0.985 : 0.97;
    const xrp = pick.bid * pick.amount * slip;
    const submit = await submitOffer({
      token: pick.token,
      currency: pick.position.currency || '',
      issuer: pick.position.issuer || '',
      xrp,
      tokens: tokensOf(pick.amount),
      mode: 'auto',
      source: 'desk_exit_rule',
      side: 'sell',
    });
    const row = {
      token: pick.token,
      tokens: tokensOf(pick.amount),
      at: new Date().toISOString(),
      why: pick.why,
      ok: !!submit.ok,
      hash: 'hash' in submit ? submit.hash : undefined,
      result: ('result' in submit && submit.result) || ('code' in submit && submit.code) || ('error' in submit && submit.error) || 'unknown',
    };
    recent.unshift(row);
    out.unshift({ token: pick.token, bid: pick.bid, action: submit.ok ? `sold on ${pick.why}` : `${pick.why} failed: ${row.result}` });
  }

  await setTrading('app-exits', { recent: recent.slice(0, 30), at: new Date().toISOString() });
  return out;
}
