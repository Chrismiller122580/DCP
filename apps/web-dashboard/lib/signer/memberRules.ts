import { dropsToXrp } from '@/lib/signer/rules';
import { formatXrplIouValue, normalizeOfferCreateIouAmounts } from '@/lib/xrplIou';

export const MEMBER_ALLOWED_TX = new Set(['OfferCreate', 'TrustSet']);
export const MEMBER_FORBIDDEN_TX = new Set(['Payment', 'SetRegularKey', 'AccountSet']);

export type MemberIouAmount = {
  currency: string;
  issuer: string;
  value: string;
};

export type MemberTx = {
  TransactionType?: string;
  Account?: string;
  Destination?: string;
  TakerGets?: unknown;
  TakerPays?: unknown;
  LimitAmount?: unknown;
  RegularKey?: string;
  Flags?: number;
};

export type MemberTradeLimits = {
  wallet: string;
  minTradeXrp: number;
  maxTradeXrp: number;
};

export function memberOfferXrp(tx: MemberTx | null | undefined): number | null {
  if (!tx || tx.TransactionType !== 'OfferCreate') return null;
  const getsXrp = dropsToXrp(tx.TakerGets);
  if (getsXrp != null) return getsXrp;
  const paysXrp = dropsToXrp(tx.TakerPays);
  if (paysXrp != null) return paysXrp;
  return null;
}

function roundIouField(amount: unknown): unknown {
  if (!amount || typeof amount !== 'object') return amount;
  const row = amount as { currency?: unknown; issuer?: unknown; value?: unknown };
  if (row.currency == null || row.issuer == null || row.value == null) return amount;
  return {
    currency: String(row.currency),
    issuer: String(row.issuer),
    value: formatXrplIouValue(String(row.value)),
  };
}

export function roundMemberOfferCreate(tx: MemberTx): MemberTx {
  if (tx.TransactionType === 'OfferCreate') {
    return normalizeOfferCreateIouAmounts(tx);
  }
  if (tx.TransactionType !== 'TrustSet') return tx;
  return {
    ...tx,
    LimitAmount: roundIouField(tx.LimitAmount),
  };
}

export function memberOfferIouValues(tx: MemberTx): string[] {
  const values: string[] = [];
  for (const field of [tx.TakerGets, tx.TakerPays, tx.LimitAmount]) {
    if (field && typeof field === 'object' && 'value' in (field as object)) {
      values.push(String((field as { value: unknown }).value));
    }
  }
  return values;
}

export function validateMemberSignedTx(
  tx: MemberTx | null | undefined,
  limits: MemberTradeLimits,
): { ok: true; amountXrp: number | null } | { ok: false; code: string } {
  if (!tx || typeof tx !== 'object') return { ok: false, code: 'TX_REQUIRED' };

  const type = String(tx.TransactionType || '');
  if (MEMBER_FORBIDDEN_TX.has(type) || type === 'Payment' || type === 'SetRegularKey' || type === 'AccountSet') {
    return { ok: false, code: 'TX_TYPE_FORBIDDEN' };
  }
  if (!MEMBER_ALLOWED_TX.has(type)) {
    return { ok: false, code: 'TX_TYPE_FORBIDDEN' };
  }

  if (!tx.Account || tx.Account !== limits.wallet) {
    return { ok: false, code: 'ACCOUNT_MISMATCH' };
  }

  if (tx.Destination && tx.Destination !== limits.wallet) {
    return { ok: false, code: 'CROSS_ACCOUNT_FORBIDDEN' };
  }

  if (type === 'TrustSet') {
    return { ok: true, amountXrp: null };
  }

  const amountXrp = memberOfferXrp(tx);
  if (amountXrp == null) return { ok: false, code: 'TRADE_SIZE_UNKNOWN' };
  const sell = dropsToXrp(tx.TakerPays) != null && !!tx.TakerGets && typeof tx.TakerGets === 'object';
  if (sell) {
    if (!(amountXrp > 0)) return { ok: false, code: 'TRADE_SIZE_UNKNOWN' };
    return { ok: true, amountXrp };
  }
  if (amountXrp < limits.minTradeXrp) return { ok: false, code: 'TRADE_TOO_SMALL' };
  if (amountXrp > limits.maxTradeXrp) return { ok: false, code: 'TRADE_TOO_LARGE' };
  return { ok: true, amountXrp };
}

export function roundedMemberTokenAmount(value: number | string): string {
  return formatXrplIouValue(value);
}
