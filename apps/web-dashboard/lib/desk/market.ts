import { LEVEL5, SIZE_FIT_STEPS, poolTierSizeXrp } from './rules';
import type { BookLevel, Market } from './types';

export function tokAmt(amount: unknown): number {
  if (amount && typeof amount === 'object' && 'value' in (amount as object)) {
    return Number((amount as { value: string }).value);
  }
  return Number(amount) / 1e6;
}

/** AMM buy price in XRP per token, including the pool trading fee. */
export function ammAsk(market: Market): number | null {
  if (!(market.spot > 0) || !(market.fee >= 0) || market.fee >= 1) return null;
  return market.spot / (1 - market.fee);
}

/** AMM sell price in XRP per token, including the pool trading fee. */
export function ammBid(market: Market): number | null {
  if (!(market.spot > 0) || !(market.fee >= 0) || market.fee >= 1) return null;
  return market.spot * (1 - market.fee);
}

/** Best executable ask across the CLOB and the AMM, including the pool trading fee. */
export function executableAsk(market: Market): number | null {
  const asks = market.asks.map((row) => row.price).filter((price) => price > 0);
  const poolAsk = ammAsk(market);
  if (poolAsk != null) asks.push(poolAsk);
  if (!asks.length) return null;
  return Math.min(...asks);
}

/** Best executable bid across the CLOB and the AMM, including the pool trading fee. */
export function executableBid(market: Market): number | null {
  const bids = market.bids.map((row) => row.price).filter((price) => price > 0);
  const poolBid = ammBid(market);
  if (poolBid != null) bids.push(poolBid);
  if (!bids.length) return null;
  return Math.max(...bids);
}

/**
 * Best executable bid/ask across the CLOB and the AMM.
 * XRPL routes through whichever venue is tighter, so the spread cap must use both.
 */
export function executableBidAsk(market: Market): { bid: number; ask: number } | null {
  const ask = executableAsk(market);
  const bid = executableBid(market);
  if (ask == null || bid == null) return null;
  return { ask, bid };
}

/**
 * Average buy price for `sizeXrp`, walking CLOB asks and the AMM together.
 * Falls back to the combined top-of-book ask when the book cannot fill the size.
 */
export function executeAskForSize(market: Market, sizeXrp: number): number | null {
  const top = executableAsk(market);
  if (top == null) return null;
  if (sizeXrp > 0) {
    const { spent, got } = simBuy(sizeXrp, market);
    if (got > 0 && spent > 0) return spent / got;
  }
  return top;
}

/**
 * Average sell price for `qty` tokens, walking CLOB bids and the AMM together.
 * Falls back to the combined top-of-book bid when the book cannot fill the size.
 */
export function executeBidForSize(market: Market, qty: number): number | null {
  const top = executableBid(market);
  if (top == null) return null;
  if (qty > 0) {
    const proceeds = simSell(qty, market);
    if (proceeds > 0) return proceeds / qty;
  }
  return top;
}

export function spreadPct(market: Market): number | null {
  const book = executableBidAsk(market);
  if (!book) return null;
  const mid = (book.ask + book.bid) / 2;
  if (!(mid > 0)) return null;
  return ((book.ask - book.bid) / mid) * 100;
}

export function simBuy(budget: number, market: Market): { spent: number; got: number } {
  const asks = market.asks.map((row) => ({ ...row }));
  let spent = 0;
  let got = 0;
  let bi = 0;
  let ax = market.X;
  let at = market.T;
  const fee = market.fee;
  let n = 0;
  while (budget - spent > 1e-7 && n < 100000) {
    n += 1;
    const rem = budget - spent;
    const ammp = at > 0 ? ax / at / (1 - fee) : Infinity;
    if (bi < asks.length && asks[bi].price <= ammp) {
      const take = Math.min(asks[bi].xrp, rem);
      spent += take;
      got += take / asks[bi].price;
      asks[bi].xrp -= take;
      asks[bi].tok -= take / asks[bi].price;
      if (asks[bi].xrp <= 1e-6) bi += 1;
    } else if (at > 0) {
      const take = rem;
      const out = at - (ax * at) / (ax + take * (1 - fee));
      ax += take;
      at -= out;
      spent += take;
      got += out;
    } else {
      break;
    }
  }
  return { spent, got };
}

export function simSell(qty: number, market: Market): number {
  const bids = market.bids.map((row) => ({ ...row }));
  let left = qty;
  let xrp = 0;
  let bi = 0;
  let ax = market.X;
  let at = market.T;
  const fee = market.fee;
  let n = 0;
  while (left > 1e-7 && n < 100000) {
    n += 1;
    const ammp = at > 0 ? (ax / at) * (1 - fee) : -1;
    if (bi < bids.length && bids[bi].price >= ammp) {
      const take = Math.min(bids[bi].tok, left);
      xrp += take * bids[bi].price;
      left -= take;
      bids[bi].tok -= take;
      if (bids[bi].tok <= 1e-6) bi += 1;
    } else if (at > 0) {
      const ch = Math.min(left, at / 2000);
      const xo = ax - (ax * at) / (at + ch * (1 - fee));
      ax -= xo;
      at += ch;
      xrp += xo;
      left -= ch;
    } else {
      break;
    }
  }
  return xrp;
}

export type FeeMargin = {
  ok: boolean;
  why: string[];
  reason?: string;
  netTpPct: number | null;
  costPct: number | null;
  coverageX: number | null;
  netTpXrp: number | null;
  spreadPct: number | null;
  impactPct: number | null;
  tpGrossPct: number | null;
  avgPrice: number | null;
  spot: number | null;
  filledXrp: number | null;
};

export function feeMargin(
  market: Market,
  size: number,
  opts: {
    tpPct?: number;
    rtFee?: number;
    minNet?: number;
    minCov?: number;
    minNetXrp?: number;
    tpNetBasis?: boolean;
  } = {},
): FeeMargin {
  const tpNet = opts.tpPct ?? LEVEL5.takeProfitNetPct;
  const rt = opts.rtFee ?? LEVEL5.roundTripFeePct;
  const minNet = opts.minNet ?? LEVEL5.minNetTpPct;
  const minCov = opts.minCov ?? LEVEL5.minCostCoverageX;
  const minNetXrp = opts.minNetXrp ?? LEVEL5.minNetProfitXrp;
  const tpNetBasis = opts.tpNetBasis ?? LEVEL5.takeProfitBasis === 'net_after_costs';
  const spread = spreadPct(market);
  const { spent, got } = simBuy(size, market);
  if (got <= 0 || spent < size * 0.999) {
    return {
      ok: false,
      why: [],
      reason: `not enough liquidity for ${size.toFixed(2)} XRP`,
      netTpPct: null,
      costPct: null,
      coverageX: null,
      netTpXrp: null,
      spreadPct: spread,
      impactPct: null,
      tpGrossPct: null,
      avgPrice: null,
      spot: market.spot,
      filledXrp: spent,
    };
  }
  const avg = size / got;
  const impact = Math.max(0, (avg / market.spot - 1) * 100);
  const sp = Math.max(0, spread || 0);
  const cost = rt + sp + 2 * impact;
  const tp = tpNetBasis ? tpNet + cost : tpNet;
  const net = tp - cost;
  const cov = cost > 0 ? tp / cost : null;
  const netXrp = (size * net) / 100;
  const why: string[] = [];
  if (net < minNet - 1e-9) {
    why.push(`net TP ${net.toFixed(1)}% < ${minNet.toFixed(1)}% (TP ${tp}% - fees ${rt}% - spread ${sp.toFixed(2)}% - 2x impact ${impact.toFixed(2)}%)`);
  }
  if (cov != null && cov < minCov - 1e-9) {
    why.push(`coverage ${cov.toFixed(2)}x < ${minCov.toFixed(1)}x (TP ${tp}% vs cost ${cost.toFixed(2)}%)`);
  }
  if (netXrp < minNetXrp - 1e-9) {
    why.push(`net profit at TP ${netXrp.toFixed(3)} XRP < ${minNetXrp.toFixed(2)} XRP (${size.toFixed(2)} XRP x ${net.toFixed(1)}%)`);
  }
  return {
    ok: why.length === 0,
    why,
    netTpPct: round(net, 3),
    costPct: round(cost, 3),
    coverageX: cov == null ? null : round(cov, 2),
    netTpXrp: round(netXrp, 4),
    spreadPct: round(sp, 3),
    impactPct: round(impact, 3),
    tpGrossPct: round(tp, 3),
    avgPrice: avg,
    spot: market.spot,
    filledXrp: spent,
  };
}

export function sizeFit(
  market: Market,
  size: number,
  minTrade = LEVEL5.minTradeXrp,
  slipCap = LEVEL5.maxEntrySlippagePct,
): { fitted: number | null; margin: FeeMargin | null } {
  const steps = SIZE_FIT_STEPS.filter((x) => minTrade <= x && x < size);
  if (minTrade < size && !steps.includes(minTrade)) steps.push(minTrade);
  steps.sort((a, b) => b - a);

  const chk = (sz: number) => {
    const f = feeMargin(market, sz);
    const ok = f.ok && f.impactPct != null && f.impactPct <= slipCap + 1e-9;
    return { ok, f };
  };

  let hiFail = size;
  for (const st of steps) {
    const { ok, f } = chk(st);
    if (ok) {
      let lo = st;
      let hi = hiFail;
      let best = st;
      for (let i = 0; i < 7; i++) {
        const mid = (lo + hi) / 2;
        const next = chk(mid);
        if (next.ok) {
          best = mid;
          lo = mid;
        } else {
          hi = mid;
        }
      }
      best = best >= st ? Math.floor(best) : st;
      const last = chk(best);
      if (!last.ok) return { fitted: st, margin: f };
      return { fitted: best, margin: last.f };
    }
    hiFail = st;
  }
  return { fitted: null, margin: null };
}

export function plannedSize(spendable: number, goalTaper = 1, poolXrp?: number | null): number {
  const poolCap = poolXrp == null ? LEVEL5.maxPositionXrp : poolTierSizeXrp(poolXrp) || LEVEL5.maxPositionXrp;
  const raw = Math.min((LEVEL5.positionSizePctOfSpendable / 100) * spendable, LEVEL5.maxPositionXrp, poolCap) * goalTaper;
  return Math.floor(raw * 1e6) / 1e6;
}

export function goalTaper(targetXrp: number | null, netPnl: number | null): number {
  if (targetXrp && netPnl != null && netPnl > 0) {
    return Math.min(1, Math.max(0.25, (targetXrp - netPnl) / targetXrp));
  }
  return 1;
}

function round(n: number, d: number) {
  const p = 10 ** d;
  return Math.round(n * p) / p;
}

export function emptyMarket(): Market {
  return { X: 0, T: 1, fee: 0, spot: 0, asks: [], bids: [] };
}

export function bookFromOffers(
  asksRaw: unknown[],
  bidsRaw: unknown[],
): { asks: BookLevel[]; bids: BookLevel[] } {
  const asks: BookLevel[] = [];
  const bids: BookLevel[] = [];
  for (const raw of asksRaw) {
    const o = raw as { taker_gets_funded?: unknown; TakerGets?: unknown; taker_pays_funded?: unknown; TakerPays?: unknown };
    const g = tokAmt(o.taker_gets_funded ?? o.TakerGets);
    const p = tokAmt(o.taker_pays_funded ?? o.TakerPays);
    if (g > 0 && p > 0) asks.push({ price: p / g, tok: g, xrp: p });
  }
  for (const raw of bidsRaw) {
    const o = raw as { taker_gets_funded?: unknown; TakerGets?: unknown; taker_pays_funded?: unknown; TakerPays?: unknown };
    const g = tokAmt(o.taker_gets_funded ?? o.TakerGets);
    const p = tokAmt(o.taker_pays_funded ?? o.TakerPays);
    if (g > 0 && p > 0) bids.push({ price: g / p, tok: p, xrp: g });
  }
  asks.sort((a, b) => a.price - b.price);
  bids.sort((a, b) => b.price - a.price);
  return { asks, bids };
}
