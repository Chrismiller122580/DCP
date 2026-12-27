import { decodeCurrency } from '@/lib/currency';
import { TRADING_WALLET } from '@/lib/signer/rules';

const PROCEEDS = 'rDBKBf4sZ1gfkZ82jzKHzjVhssnEcNcesw';

export type ActivityRow = {
  hash: unknown;
  time: string | null;
  type: string;
  token: string;
  amount: number | null;
  tokenAmount?: number | null;
  status: string;
};

export function roundXrp(value: number, digits = 6): number {
  const p = 10 ** digits;
  return Math.round(value * p) / p;
}

function dropsToXrp(value: unknown): number | null {
  if (typeof value === 'number' && Number.isFinite(value)) return roundXrp(value / 1e6);
  if (typeof value === 'string' && /^-?\d+$/.test(value.trim())) return roundXrp(Number(value) / 1e6);
  return null;
}

export function parseXrplAmount(value: unknown): { amount: number | null; token: string } {
  if (value == null || value === 'unavailable') return { amount: null, token: 'XRP' };
  const xrp = dropsToXrp(value);
  if (xrp != null) return { amount: xrp, token: 'XRP' };
  if (typeof value === 'object') {
    const obj = value as { value?: unknown; currency?: unknown };
    const amount = obj.value != null && Number.isFinite(Number(obj.value)) ? Number(obj.value) : null;
    const token = decodeCurrency(String(obj.currency || '')) || 'XRP';
    return { amount, token };
  }
  return { amount: null, token: 'XRP' };
}

function walletTokenDelta(
  meta: Record<string, unknown>,
  wallet: string,
  currency?: string,
): { xrp: number; token: number; feeXrp: number } {
  let xrp = 0;
  let token = 0;
  const nodes = (meta.AffectedNodes as Record<string, unknown>[]) || [];
  for (const n of nodes) {
    const nd = (n.ModifiedNode || n.DeletedNode || n.CreatedNode) as Record<string, unknown> | undefined;
    if (!nd) continue;
    const f = (nd.FinalFields || nd.NewFields || {}) as Record<string, unknown>;
    const pf = (nd.PreviousFields || {}) as Record<string, unknown>;
    if (nd.LedgerEntryType === 'AccountRoot' && f.Account === wallet && (pf.Balance != null || f.Balance != null)) {
      const prev = Number(pf.Balance ?? f.Balance ?? 0);
      const next = Number(f.Balance ?? 0);
      if (pf.Balance != null) xrp += (next - prev) / 1e6;
    } else if (nd.LedgerEntryType === 'RippleState') {
      const hi = (f.HighLimit || {}) as { issuer?: string };
      const lo = (f.LowLimit || {}) as { issuer?: string };
      let sign = 0;
      if (hi.issuer === wallet) sign = -1;
      else if (lo.issuer === wallet) sign = 1;
      else continue;
      const newFields = (nd.NewFields || {}) as Record<string, unknown>;
      const bal = (f.Balance || newFields.Balance) as { value?: string; currency?: string } | undefined;
      const prev = (pf.Balance || { value: '0' }) as { value?: string };
      if (!bal?.currency) continue;
      if (currency && bal.currency !== currency && decodeCurrency(bal.currency) !== decodeCurrency(currency)) continue;
      const d = sign * (Number(bal.value || 0) - Number(prev.value || 0));
      token += d;
    }
  }
  return { xrp, token, feeXrp: 0 };
}

function offerCurrency(tx: Record<string, unknown>): string {
  const pays = tx.TakerPays;
  const gets = tx.TakerGets;
  if (pays && typeof pays === 'object') return String((pays as { currency?: string }).currency || '');
  if (gets && typeof gets === 'object') return String((gets as { currency?: string }).currency || '');
  return '';
}

function offerLimitXrp(tx: Record<string, unknown>): number | null {
  const pays = tx.TakerPays;
  const gets = tx.TakerGets;
  const buying = !!(pays && typeof pays === 'object');
  return dropsToXrp(buying ? gets : pays);
}

export function parseActivityRow(row: Record<string, unknown>, wallet = TRADING_WALLET): ActivityRow {
  const t = ((row.tx || row.tx_json || row) as Record<string, unknown>);
  const meta = ((row.meta || {}) as Record<string, unknown>);
  const type = String(t.TransactionType || '');
  const result = typeof meta === 'object' ? String(meta.TransactionResult || '') : '';
  const date = t.date ? new Date((Number(t.date) + 946684800) * 1000).toISOString() : null;
  let kind = type;
  let token = '';
  let amount: number | null = null;
  let tokenAmount: number | null | undefined;

  if (type === 'OfferCreate') {
    const pays = t.TakerPays;
    const buying = !!(pays && typeof pays === 'object');
    kind = buying ? 'Buy' : 'Sell';
    const currency = offerCurrency(t);
    token = decodeCurrency(currency);
    const filled = meta && Array.isArray(meta.AffectedNodes) ? walletTokenDelta(meta, wallet, currency) : null;
    const feeXrp = dropsToXrp(t.Fee) || 0;
    if (filled && (Math.abs(filled.xrp) > 0 || Math.abs(filled.token) > 0)) {
      const grossXrp = buying ? Math.abs(filled.xrp) - feeXrp : Math.abs(filled.xrp) + feeXrp;
      amount = roundXrp(Math.max(0, grossXrp));
      tokenAmount = Math.abs(filled.token);
    } else {
      amount = offerLimitXrp(t);
      const tok = buying ? pays : t.TakerGets;
      tokenAmount = tok && typeof tok === 'object' && (tok as { value?: unknown }).value != null
        ? Number((tok as { value: unknown }).value)
        : null;
    }
  } else if (type === 'Payment') {
    kind = t.Destination === PROCEEDS ? 'Proceeds' : 'Payment';
    const delivered = meta.delivered_amount ?? t.Amount ?? t.DeliverMax;
    const parsed = parseXrplAmount(delivered);
    amount = parsed.amount;
    token = parsed.token || 'XRP';
  } else if (type === 'TrustSet') {
    const limit = (t.LimitAmount || {}) as { currency?: string; value?: unknown };
    token = decodeCurrency(limit.currency || '');
    amount = limit.value != null ? Number(limit.value) : null;
  }

  return {
    hash: row.hash || t.hash,
    time: date,
    type: kind,
    token,
    amount,
    ...(tokenAmount !== undefined ? { tokenAmount } : {}),
    status: result === 'tesSUCCESS' ? 'Success' : result,
  };
}

export function activityMetrics(rows: ActivityRow[]) {
  const buys = rows.filter((r) => r.type === 'Buy').length;
  const sells = rows.filter((r) => r.type === 'Sell').length;
  const proceeds = rows.filter((r) => r.type === 'Proceeds').reduce((s, r) => s + (r.amount || 0), 0);
  return { buys, sells, proceeds: roundXrp(proceeds), txCount: rows.length };
}
