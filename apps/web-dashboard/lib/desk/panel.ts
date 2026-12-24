import { LEVEL5 } from './rules';
import type { ScanRow } from './types';

const ALIAS: Record<string, string> = {
  sellnow: 'sell_now',
  'sell-now': 'sell_now',
  sell_all: 'sell_now',
  move_stop_to_be: 'move_stop_be',
  move_stop_breakeven: 'move_stop_be',
  move_stop_to_breakeven: 'move_stop_be',
  stop_be: 'move_stop_be',
  cleanup: 'cleanup_trustlines',
  cleanup_trustline: 'cleanup_trustlines',
  risk: 'risk_level',
  risk_mode: 'mode',
  interval: 'interval_min',
  set_goal: 'goal',
  prepare_buy: 'buy',
  prepare_sell: 'sell',
};

export type PanelRequest = {
  action: string;
  value: string | null;
  pending: boolean;
  raw: Record<string, unknown>;
};

export function parsePanel(raw: unknown): PanelRequest | null {
  if (!raw || typeof raw !== 'object') return null;
  const body = raw as Record<string, unknown>;
  if (body.pending === false || body.handled === true) return null;
  const actionRaw = typeof body.action === 'string' ? body.action : '';
  if (!actionRaw && body.type === 'playback') return null;
  if (!actionRaw) return null;
  let action = actionRaw.trim().toLowerCase().replace(/[\s-]+/g, '_');
  action = ALIAS[action] || action;
  const namedToken = typeof body.token === 'string' ? body.token.trim() : '';
  const parsedValue = body.value == null ? '' : String(typeof body.value === 'object' ? (body.value as { token?: string }).token || '' : body.value).trim();
  const sellAction = action === 'sell' || action === 'sell_now';
  const value = sellAction ? (namedToken || parsedValue) : parsedValue;
  return { action, value: value || null, pending: body.pending !== false, raw: body };
}

export function evaluatePanel(opts: {
  req: PanelRequest;
  openCount: number;
  scan: ScanRow[];
  globalBlocks: string[];
  mode: 'shadow' | 'live';
  maxOpen?: number;
}): Record<string, unknown> {
  const { req } = opts;
  const maxOpen = opts.maxOpen ?? LEVEL5.maxOpenPositions;
  if (req.action === 'buy') {
    if (opts.openCount >= maxOpen) {
      return { ok: false, action: 'buy', result: `open positions ${opts.openCount} >= max ${maxOpen}` };
    }
    if (opts.globalBlocks.length) {
      return { ok: false, action: 'buy', result: opts.globalBlocks.join('; ') };
    }
    const wanted = req.value && !/^(buy|prepare|any|auto|best)$/i.test(req.value) ? req.value.toUpperCase() : null;
    const cands = wanted
      ? opts.scan.filter((r) => r.token === wanted || r.currency.toUpperCase() === wanted)
      : opts.scan.filter((r) => r.passed).sort((a, b) => b.poolXrp - a.poolXrp);
    if (!cands.length) return { ok: false, action: 'buy', result: wanted ? `"${wanted}" is not in the scan` : 'no token passes Level 5 entry filters' };
    const pick = cands[0];
    if (!pick.passed) return { ok: false, action: 'buy', token: pick.token, result: pick.reason };
    return {
      ok: true,
      action: 'buy',
      token: pick.token,
      sizeXrp: pick.fittedXrp ?? pick.sizeXrp,
      needsTrustset: pick.needsTrustset,
      shadow: opts.mode === 'shadow',
      result: opts.mode === 'shadow' ? `shadow buy ${pick.token} ${pick.fittedXrp ?? pick.sizeXrp} XRP` : `live buy ${pick.token}`,
    };
  }
  if (req.action === 'sell' || req.action === 'sell_now') {
    if (!req.value) {
      return { ok: false, action: req.action, result: 'sell needs the token from that open position' };
    }
    return { ok: true, action: req.action, token: req.value, shadow: opts.mode === 'shadow', result: `prepare sell ${req.value}` };
  }
  if (req.action === 'move_stop_be') {
    return { ok: true, action: req.action, token: req.value, result: `move stop to break-even for ${req.value || 'open position'}` };
  }
  if (['mode', 'risk_level', 'interval_min', 'goal', 'lock_goal', 'lock_risk', 'unlock_goal', 'unlock_risk', 'cleanup_trustlines'].includes(req.action)) {
    return { ok: true, action: req.action, value: req.value, result: `panel ${req.action} ${req.value ?? ''}`.trim() };
  }
  return { ok: false, action: req.action, result: `unknown action "${req.action}"` };
}
