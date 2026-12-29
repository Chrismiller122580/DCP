import { executableAsk, executableBid, executeAskForSize, executeBidForSize } from './market';
import type { Market } from './types';

/** Existing /execute buy limit: reject when limit > ask * 1.015. */
export const EXECUTE_BUY_ASK_CAP = 1.015;
/** Existing /execute sell limit: reject PRICE_ABOVE_BOOK when limit > bid * 1.02. */
export const EXECUTE_SELL_BID_CAP = 1.02;

export function quoteExecuteAsk(market: Market | null | undefined, sizeXrp?: number): number | null {
  if (!market) return null;
  if (sizeXrp != null && sizeXrp > 0) return executeAskForSize(market, sizeXrp);
  return executableAsk(market);
}

export function quoteExecuteBid(market: Market | null | undefined, qty?: number): number | null {
  if (!market) return null;
  if (qty != null && qty > 0) return executeBidForSize(market, qty);
  return executableBid(market);
}

export function buyLimitReject(limit: number, ask: number | null): 'NO_ASK' | 'OVERPAY' | null {
  if (!ask) return 'NO_ASK';
  if (limit > ask * EXECUTE_BUY_ASK_CAP) return 'OVERPAY';
  return null;
}

export function sellLimitReject(limit: number, bid: number | null): 'NO_BID' | 'PRICE_ABOVE_BOOK' | null {
  if (!bid) return 'NO_BID';
  if (limit > bid * EXECUTE_SELL_BID_CAP) return 'PRICE_ABOVE_BOOK';
  return null;
}
