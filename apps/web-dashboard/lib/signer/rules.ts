export const TRADING_WALLET = 'rNBYkS1ZHSekLLoFHGAvbTtgAaXXi9Fm71';
export const MIN_TRADE_XRP = 25;
export const MAX_TRADE_XRP = 400;
export const STABLECOINS = new Set(['USDC', 'USDT', 'USD', 'CNY']);

export type SignRequest = {
  kind: 'entry' | 'exit' | 'trustset_add' | 'trustset_remove';
  source: 'desk_entry' | 'panel_buy' | 'desk_exit_rule' | 'panel_sell';
  mode: 'auto' | 'exits_only' | 'paused';
  token?: string;
  amountXrp?: number;
  signingEnabled?: boolean;
};

export function validate(req: SignRequest): { ok: true } | { ok: false; code: string } {
  if (req.signingEnabled === false) return { ok: false, code: 'SIGNING_DISABLED' };

  const entryKinds = new Set(['entry', 'trustset_add']);
  if (entryKinds.has(req.kind) && req.mode !== 'auto') {
    return { ok: false, code: 'MODE_BLOCKS_ENTRY' };
  }

  if (req.kind === 'entry' && req.token && STABLECOINS.has(req.token.toUpperCase())) {
    return { ok: false, code: 'STABLE_EXCLUDED' };
  }

  if (req.kind === 'entry') {
    if (req.amountXrp != null && req.amountXrp < MIN_TRADE_XRP) return { ok: false, code: 'TRADE_TOO_SMALL' };
    if (req.amountXrp != null && req.amountXrp > MAX_TRADE_XRP) return { ok: false, code: 'TRADE_TOO_LARGE' };
  }

  const entrySources = new Set(['desk_entry', 'panel_buy']);
  const exitSources = new Set(['desk_exit_rule', 'panel_sell']);
  if (entryKinds.has(req.kind) && !entrySources.has(req.source)) {
    return { ok: false, code: 'SOURCE_KIND_MISMATCH' };
  }
  if ((req.kind === 'exit' || req.kind === 'trustset_remove') && !exitSources.has(req.source)) {
    return { ok: false, code: 'SOURCE_KIND_MISMATCH' };
  }

  return { ok: true };
}

export function rejectPayment(): { ok: false; code: string } {
  return { ok: false, code: 'TX_TYPE_FORBIDDEN' };
}
