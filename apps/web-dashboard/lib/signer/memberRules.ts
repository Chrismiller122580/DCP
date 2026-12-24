import { dropsToXrp } from '@/lib/signer/rules';

export const MEMBER_ALLOWED_TX = new Set(['OfferCreate', 'TrustSet']);
export const MEMBER_FORBIDDEN_TX = new Set(['Payment', 'SetRegularKey', 'AccountSet']);

export type MemberTx = {
  TransactionType?: string;
  Account?: string;
  Destination?: string;
  TakerGets?: unknown;
  TakerPays?: unknown;
  RegularKey?: string;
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
  if (amountXrp < limits.minTradeXrp) return { ok: false, code: 'TRADE_TOO_SMALL' };
  if (amountXrp > limits.maxTradeXrp) return { ok: false, code: 'TRADE_TOO_LARGE' };
  return { ok: true, amountXrp };
}
