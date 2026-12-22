import { TRADING_WALLET } from './rules';
import { decodeCurrency } from './currency';
import { accountTx } from './rpc';
import type { ClosedPosition, RealizedFill } from './types';

export type LedgerLot = { openedAt: string | null; qty: number; cost: number; currency: string; issuer: string };

export type LedgerActivity = {
  sells: ClosedPosition[];
  fills: RealizedFill[];
  lots: Record<string, LedgerLot>;
};

function ledgerChanges(meta: Record<string, unknown>): { xrp: number; tok: Record<string, number> } {
  let xrp = 0;
  const tok: Record<string, number> = {};
  const nodes = (meta.AffectedNodes as Record<string, unknown>[]) || [];
  for (const n of nodes) {
    const nd = (n.ModifiedNode || n.DeletedNode || n.CreatedNode) as Record<string, unknown> | undefined;
    if (!nd) continue;
    const f = (nd.FinalFields || nd.NewFields || {}) as Record<string, unknown>;
    const pf = (nd.PreviousFields || {}) as Record<string, unknown>;
    if (nd.LedgerEntryType === 'AccountRoot' && f.Account === TRADING_WALLET && pf.Balance != null) {
      xrp += (Number(f.Balance) - Number(pf.Balance)) / 1e6;
    } else if (nd.LedgerEntryType === 'RippleState' && pf.Balance) {
      const hi = (f.HighLimit || {}) as { issuer?: string };
      const lo = (f.LowLimit || {}) as { issuer?: string };
      let sign = 0;
      let other = '';
      if (hi.issuer === TRADING_WALLET) {
        sign = -1;
        other = String(lo.issuer || '');
      } else if (lo.issuer === TRADING_WALLET) {
        sign = 1;
        other = String(hi.issuer || '');
      } else continue;
      const bal = f.Balance as { value: string; currency: string };
      const prev = pf.Balance as { value: string };
      const d = sign * (Number(bal.value) - Number(prev.value));
      const k = `${bal.currency}@${other}`;
      tok[k] = (tok[k] || 0) + d;
    }
  }
  return { xrp, tok };
}

function txTime(tx: Record<string, unknown>): string | null {
  const date = Number(tx.date || 0);
  return date ? new Date((date + 946684800) * 1000).toISOString() : null;
}

function txHash(tx: Record<string, unknown>): string | undefined {
  const hash = tx.hash || tx.Hash;
  return hash ? String(hash) : undefined;
}

export function parseLedgerActivity(rows: Record<string, unknown>[]): LedgerActivity {
  const chronological = [...rows].reverse();
  const lots: Record<string, LedgerLot> = {};
  const sells: ClosedPosition[] = [];
  const fills: RealizedFill[] = [];

  for (const e of chronological) {
    const meta = (e.meta || {}) as Record<string, unknown>;
    if (meta.TransactionResult !== 'tesSUCCESS') continue;
    const tx = (e.tx || e.tx_json || {}) as Record<string, unknown>;
    const { xrp, tok } = ledgerChanges(meta);
    const at = txTime(tx);
    const hash = txHash(tx);

    for (const [k, d] of Object.entries(tok)) {
      const [currency, issuer] = k.split('@');
      const token = decodeCurrency(currency).toUpperCase();
      if (d > 0 && xrp < 0) {
        const prev = lots[token];
        const spent = Math.abs(xrp);
        if (!prev || !(prev.qty > 1e-12)) {
          lots[token] = { openedAt: at, qty: d, cost: spent, currency, issuer };
        } else {
          lots[token] = { ...prev, qty: prev.qty + d, cost: prev.cost + spent, currency, issuer };
        }
      } else if (d < 0 && xrp > 0) {
        const sold = Math.abs(d);
        const lot = lots[token];
        let pnl: number | undefined;
        if (lot && lot.qty > 1e-12) {
          const frac = Math.min(1, sold / lot.qty);
          const costSold = lot.cost * frac;
          pnl = round(xrp - costSold, 6);
          const remainQty = lot.qty - sold;
          if (remainQty > 1e-8) {
            lots[token] = { ...lot, qty: remainQty, cost: Math.max(0, lot.cost - costSold) };
          } else {
            delete lots[token];
          }
        }
        const closed: ClosedPosition = {
          token,
          currency,
          issuer,
          closedAt: at,
          exitReason: 'ledger_sell',
          realizedPnlXrp: pnl,
          realizedPnlNetXrp: pnl,
          tx: hash,
        };
        sells.push(closed);
        if (pnl != null) {
          fills.push({ token, at, pnl, tx: hash, source: 'ledger' });
        }
      }
    }
  }

  sells.reverse();
  fills.reverse();
  return { sells, fills, lots };
}

export async function loadLedgerActivity(limit = 200): Promise<LedgerActivity> {
  const rows = await accountTx(limit);
  return parseLedgerActivity(rows);
}

export async function ledgerSells(limit = 200): Promise<ClosedPosition[]> {
  const activity = await loadLedgerActivity(limit);
  return activity.sells;
}

function round(n: number, d: number) {
  const p = 10 ** d;
  return Math.round(n * p) / p;
}
