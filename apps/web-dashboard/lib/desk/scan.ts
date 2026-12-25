import { tokenName } from './currency';
import { currencyKeys } from '../currency';
import { dismissedSkipReason, isDismissedToken } from './dismissed';
import { applyEntryFilters, fourHourUptrend, slippageOk, spreadOk } from './filters';
import { feeMargin, sizeFit, spreadPct } from './market';
import { LEVEL5, poolTierSizeXrp } from './rules';
import { ammSpotAt, fetchUniverseTokens, loadMarket, validatedLedger } from './rpc';
import type { ScanRow, TokenSnap } from './types';

function snapOf(raw: Record<string, unknown>): TokenSnap {
  const currency = String(raw.currency || '');
  const token = tokenName(currency, String(raw.name || raw.currency || '')).toUpperCase();
  return {
    token,
    currency,
    issuer: String(raw.issuer || ''),
    name: String(raw.name || token),
    poolXrp: Number(raw.ammRealXrp || 0),
    vol24hXrp: Number(raw.vol24hxrp || 0),
    vol6hXrp: raw.vol6hxrp == null ? null : Number(raw.vol6hxrp),
    move24hPct: Number(raw.pro24h || 0),
    usd: raw.usd == null ? null : Number(raw.usd),
    tags: Array.isArray(raw.tags) ? raw.tags.map(String) : [],
  };
}

export async function scanUniverse(opts: {
  held: Set<string>;
  trust: Set<string>;
  plannedSize: number;
  dismissed?: Set<string>;
  maxSpreadPct?: number;
}): Promise<{ rows: ScanRow[]; notes: string[] }> {
  const maxSpreadPct = opts.maxSpreadPct ?? LEVEL5.maxSpreadPct;
  const notes: string[] = [];
  const tokens = await fetchUniverseTokens();
  const rows: ScanRow[] = [];
  let ledger = 0;
  try {
    ledger = await validatedLedger();
  } catch (e) {
    notes.push('validated ledger lookup failed: ' + String(e).slice(0, 80));
  }

  for (const raw of tokens) {
    const snap = snapOf(raw);
    if (!snap.currency || !snap.issuer) continue;
    const filt = applyEntryFilters(snap, opts.held);
    const hasTl = currencyKeys(snap.currency).some((key) => opts.trust.has(`${key}|${snap.issuer}`))
      || currencyKeys(snap.token).some((key) => opts.trust.has(`${key}|${snap.issuer}`));
    const tierCap = poolTierSizeXrp(snap.poolXrp);
    const cappedSize = tierCap > 0 ? Math.min(opts.plannedSize, tierCap) : opts.plannedSize;
    const row: ScanRow = {
      token: snap.token,
      currency: snap.currency,
      issuer: snap.issuer,
      reason: '',
      passed: filt.passed,
      inUniverse: filt.inUniverse,
      needsTrustset: !hasTl,
      move24hPct: round(snap.move24hPct, 2),
      poolXrp: Math.round(snap.poolXrp),
      vol24hXrp: Math.round(snap.vol24hXrp),
      volPaceRatio: filt.pace == null ? null : round(filt.pace, 3),
      spreadPct: null,
      impactPct: null,
      netTpPct: null,
      costPct: null,
      coverageX: null,
      netTpXrp: null,
      sizeXrp: cappedSize,
      plannedSizeXrp: cappedSize,
      fittedXrp: null,
      fourHourUp: null,
    };
    if (opts.dismissed && isDismissedToken(snap.token, snap.currency, opts.dismissed)) {
      row.passed = false;
      row.reason = dismissedSkipReason(snap.token);
      if (filt.why.length) row.reason += '; ' + filt.why.join('; ');
      rows.push(row);
      continue;
    }
    if (filt.excluded || !filt.passed) {
      row.reason = filt.why.join('; ') || 'did not pass';
      if (!filt.excluded && filt.pace != null && !filt.why.some((w) => w.startsWith('volume not rising'))) {
        row.reason += `; vol pace ${filt.pace.toFixed(2)}x (6h vs 24h avg)`;
      }
      rows.push(row);
      continue;
    }
    row.reason = `passes: ${snap.move24hPct >= 0 ? '+' : ''}${snap.move24hPct.toFixed(1)}% 24h, vol pace ${filt.pace?.toFixed(2)}x (6h vs 24h avg), pool ${Math.round(snap.poolXrp).toLocaleString()} XRP, volume ${Math.round(snap.vol24hXrp).toLocaleString()} XRP`;
    rows.push(row);
  }

  const candidates = rows
    .filter((r) => r.inUniverse || r.passed)
    .sort((a, b) => Number(b.passed) - Number(a.passed) || b.poolXrp - a.poolXrp)
    .slice(0, 30);

  for (const row of candidates) {
    try {
      const market = await loadMarket(row.currency, row.issuer);
      const spread = spreadPct(market);
      row.spreadPct = spread == null ? null : round(spread, 3);
      if (row.passed && !spreadOk(spread, maxSpreadPct)) {
        row.passed = false;
        row.reason = `signal ok (${row.move24hPct >= 0 ? '+' : ''}${row.move24hPct.toFixed(1)}% 24h); spread ${spread == null ? 'n/a' : spread.toFixed(2) + '%'} > ${maxSpreadPct.toFixed(1)}%`;
      }
      if (row.passed && ledger) {
        const then = await ammSpotAt(row.currency, row.issuer, Math.max(1, ledger - LEVEL5.fourHourLedgers));
        const up = then != null && fourHourUptrend(market.spot, then);
        row.fourHourUp = then == null ? null : up;
        if (then == null) {
          row.passed = false;
          row.reason += '; cannot verify 4h price';
        } else if (!up) {
          row.passed = false;
          row.reason += `; price not above 4h ago (${market.spot.toPrecision(6)} vs ${then.toPrecision(6)})`;
        }
      }
      if (row.passed || row.inUniverse) {
        let size = Number(row.sizeXrp ?? opts.plannedSize);
        let margin = feeMargin(market, size);
        row.impactPct = margin.impactPct;
        const slipFail = margin.impactPct != null && !slippageOk(margin.impactPct);
        if ((!margin.ok || slipFail) && LEVEL5.sizeToFit && size >= LEVEL5.minTradeXrp) {
          const fit = sizeFit(market, size);
          if (fit.fitted && fit.margin) {
            row.plannedSizeXrp = size;
            row.sizeXrp = fit.fitted;
            row.fittedXrp = fit.fitted;
            margin = fit.margin;
            size = fit.fitted;
            row.reason += `; sizeToFit: buy ${fit.fitted.toFixed(0)} XRP (planned ${row.plannedSizeXrp.toFixed(1)} XRP)`;
          } else if (row.passed) {
            row.passed = false;
            row.reason += `; no size between ${LEVEL5.minTradeXrp} and ${size.toFixed(1)} XRP passes slippage <= ${LEVEL5.maxEntrySlippagePct}% and fee margin`;
          }
        }
        row.netTpPct = margin.netTpPct;
        row.costPct = margin.costPct;
        row.coverageX = margin.coverageX;
        row.netTpXrp = margin.netTpXrp;
        row.impactPct = margin.impactPct;
        row.spreadPct = margin.spreadPct ?? row.spreadPct;
        if (row.passed && !margin.ok) {
          row.passed = false;
          row.reason += '; fee margin: ' + (margin.reason || margin.why.join('; '));
        } else if (row.passed && margin.impactPct != null && !slippageOk(margin.impactPct)) {
          row.passed = false;
          row.reason += `; slippage: price impact ${margin.impactPct.toFixed(2)}% > cap ${LEVEL5.maxEntrySlippagePct}%`;
        } else if (row.passed) {
          row.reason += `; net TP ${margin.netTpPct?.toFixed(1)}% (cost ${margin.costPct?.toFixed(2)}%, coverage ${margin.coverageX}x, net ${margin.netTpXrp} XRP)`;
          if (row.needsTrustset) row.reason += ' [needs TrustSet first: no trust line yet, +0.2 XRP reserve]';
        }
      }
    } catch (e) {
      if (row.passed) {
        row.passed = false;
        row.reason = 'entry-rule check failed, not preparing: ' + String(e).slice(0, 100);
      }
    }
  }

  const short = rows
    .filter((r) => !r.reason.startsWith('excluded'))
    .filter((r) => r.inUniverse || r.passed || r.reason.startsWith('dismissed:'))
    .sort((a, b) => Number(b.passed) - Number(a.passed) || b.poolXrp - a.poolXrp)
    .slice(0, 30);
  for (const row of rows) {
    if (row.reason.startsWith('dismissed:') && !short.includes(row)) short.push(row);
  }

  return { rows: short, notes };
}

function round(n: number, d: number) {
  const p = 10 ** d;
  return Math.round(n * p) / p;
}
