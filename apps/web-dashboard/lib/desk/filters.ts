import { decodeCurrency } from './currency';
import { LEVEL5, STABLE_NAMES, STABLE_USD_BAND, WRAPPED_TOKENS } from './rules';
import type { TokenSnap } from './types';

export function volPace(vol6h: number | null, vol24h: number): number | null {
  if (vol6h == null || !(vol24h > 0)) return null;
  return (vol6h * 4) / vol24h;
}

export function stableWhy(token: TokenSnap): string | null {
  const name = String(token.token || token.name || '').toUpperCase();
  const cur = decodeCurrency(token.currency).toUpperCase();
  if (STABLE_NAMES.has(name) || STABLE_NAMES.has(cur)) return `name ${STABLE_NAMES.has(name) ? name : cur}`;
  if (token.tags.some((t) => String(t).toLowerCase() === 'stablecoin')) return 'xrpl.to tag Stablecoin';
  if (token.usd != null && token.usd >= STABLE_USD_BAND[0] && token.usd <= STABLE_USD_BAND[1]) {
    return `USD price ${token.usd.toFixed(3)} within ${STABLE_USD_BAND[0].toFixed(2)}-${STABLE_USD_BAND[1].toFixed(2)} peg band`;
  }
  return null;
}

export function wrappedWhy(token: TokenSnap): string | null {
  const name = String(token.token || '').toUpperCase();
  if (WRAPPED_TOKENS.has(name) || WRAPPED_TOKENS.has(decodeCurrency(token.currency).toUpperCase())) {
    return 'excluded (wrapped/pegged/outside-asset token)';
  }
  return null;
}

export type FilterResult = {
  excluded: boolean;
  passed: boolean;
  inUniverse: boolean;
  why: string[];
  pace: number | null;
};

export function applyEntryFilters(token: TokenSnap, held: Set<string>): FilterResult {
  const name = String(token.token || '').toUpperCase();
  const wrapped = wrappedWhy(token);
  const stable = stableWhy(token);
  if (stable) {
    return { excluded: true, passed: false, inUniverse: false, why: [`excluded (stablecoin: ${stable}; no new entries)`], pace: volPace(token.vol6hXrp, token.vol24hXrp) };
  }
  if (wrapped) {
    return { excluded: true, passed: false, inUniverse: false, why: [wrapped], pace: volPace(token.vol6hXrp, token.vol24hXrp) };
  }

  const why: string[] = [];
  const pace = volPace(token.vol6hXrp, token.vol24hXrp);
  if (token.poolXrp < LEVEL5.minPoolXrp) why.push(`AMM pool ${Math.round(token.poolXrp).toLocaleString()} XRP < ${LEVEL5.minPoolXrp.toLocaleString()}`);
  if (token.vol24hXrp < LEVEL5.min24hVolumeXrp) why.push(`24h volume ${Math.round(token.vol24hXrp).toLocaleString()} XRP < ${LEVEL5.min24hVolumeXrp.toLocaleString()}`);
  if (!(token.move24hPct >= LEVEL5.entryMoveMinPct && token.move24hPct <= LEVEL5.entryMoveMaxPct)) {
    why.push(`24h move ${token.move24hPct >= 0 ? '+' : ''}${token.move24hPct.toFixed(1)}% outside +${LEVEL5.entryMoveMinPct} to +${LEVEL5.entryMoveMaxPct}%`);
  }
  if (pace == null || pace < LEVEL5.minVolPaceRatio) {
    why.push(`volume not rising (vol pace ${pace == null ? 'n/a' : pace.toFixed(2) + 'x'} < ${LEVEL5.minVolPaceRatio.toFixed(2)}x)`);
  }

  let passed = why.length === 0;
  if (passed && (held.has(name) || held.has(token.currency.toUpperCase()))) {
    passed = false;
    why.push(`meets signal (${token.move24hPct >= 0 ? '+' : ''}${token.move24hPct.toFixed(1)}% 24h) but already held`);
  }
  const inUniverse = token.poolXrp >= LEVEL5.minPoolXrp && token.vol24hXrp >= LEVEL5.min24hVolumeXrp;
  return { excluded: false, passed, inUniverse, why, pace };
}

export function fourHourUptrend(priceNow: number, priceThen: number): boolean {
  return priceNow > priceThen;
}

export function spreadOk(spread: number | null, maxSpreadPct: number = LEVEL5.maxSpreadPct): boolean {
  return spread != null && spread <= maxSpreadPct + 1e-9;
}

export function slippageOk(impactPct: number | null): boolean {
  return impactPct != null && impactPct <= LEVEL5.maxEntrySlippagePct + 1e-9;
}
