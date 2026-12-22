import { TRADING_WALLET } from './rules';
import { decodeCurrency } from './currency';
import { accountTx } from './rpc';
import type { ClosedPosition } from './types';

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

export async function ledgerSells(limit = 200): Promise<ClosedPosition[]> {
  const rows = await accountTx(limit);
  const out: ClosedPosition[] = [];
  for (const e of rows) {
    const meta = (e.meta || {}) as Record<string, unknown>;
    if (meta.TransactionResult !== 'tesSUCCESS') continue;
    const tx = (e.tx || e.tx_json || {}) as Record<string, unknown>;
    const { xrp, tok } = ledgerChanges(meta);
    if (xrp <= 0) continue;
    for (const [k, d] of Object.entries(tok)) {
      if (d >= 0) continue;
      const [currency, issuer] = k.split('@');
      const date = Number(tx.date || 0);
      out.push({
        token: decodeCurrency(currency).toUpperCase(),
        currency,
        issuer,
        closedAt: date ? new Date((date + 946684800) * 1000).toISOString() : null,
        exitReason: 'ledger_sell',
      });
    }
  }
  return out;
}
