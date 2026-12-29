import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { ammAsk, ammBid } from './market';
import { buyLimitReject, quoteExecuteAsk, quoteExecuteBid, sellLimitReject } from './executeQuote';
import type { Market } from './types';

function market(over: Partial<Market> = {}): Market {
  return {
    X: 100_000,
    T: 10_000_000,
    fee: 0.005,
    spot: 0.01,
    asks: [],
    bids: [],
    ...over,
  };
}

describe('/execute AMM + CLOB quotes', () => {
  it('lets an AMM-only buy pass when the CLOB has no asks', () => {
    const ammOnly = market({ asks: [], bids: [] });
    const ask = quoteExecuteAsk(ammOnly, 84);
    assert.ok(ask != null && ask > 0);
    assert.ok(Math.abs((ask as number) - (ammAsk(ammOnly) as number)) < 0.0002);
    const limit = (ask as number) * 1.001;
    assert.equal(buyLimitReject(limit, ask), null);
    assert.equal(buyLimitReject(limit, null), 'NO_ASK');
  });

  it('lets an AMM-only sell pass when the CLOB has no bids', () => {
    const ammOnly = market({ asks: [], bids: [] });
    const qty = 8_400;
    const bid = quoteExecuteBid(ammOnly, qty);
    assert.ok(bid != null && bid > 0);
    assert.ok(Math.abs((bid as number) - (ammBid(ammOnly) as number)) < 0.0002);
    const limit = (bid as number) * 0.999;
    assert.equal(sellLimitReject(limit, bid), null);
    assert.equal(sellLimitReject(limit, null), 'NO_BID');
  });

  it('returns NO_ASK and NO_BID only when both CLOB and AMM are empty', () => {
    const empty = market({ X: 0, T: 0, fee: 0, spot: 0, asks: [], bids: [] });
    assert.equal(quoteExecuteAsk(empty, 84), null);
    assert.equal(quoteExecuteBid(empty, 1000), null);
    assert.equal(buyLimitReject(0.01, quoteExecuteAsk(empty, 84)), 'NO_ASK');
    assert.equal(sellLimitReject(0.01, quoteExecuteBid(empty, 1000)), 'NO_BID');
  });

  it('uses the AMM when the CLOB bid is worse than the pool', () => {
    const clobWorse = market({
      asks: [{ price: 0.0108, tok: 1_000_000, xrp: 10_800 }],
      bids: [{ price: 0.0090, tok: 1_000_000, xrp: 9_000 }],
    });
    const bid = quoteExecuteBid(clobWorse, 5_000);
    const poolBid = ammBid(clobWorse);
    assert.ok(bid != null && poolBid != null);
    assert.ok((bid as number) > 0.0090);
    assert.ok(Math.abs((bid as number) - (poolBid as number)) < 0.0003);
    const xahLikeLimit = 0.01005;
    assert.equal(sellLimitReject(xahLikeLimit, 0.0090), 'PRICE_ABOVE_BOOK');
    assert.equal(sellLimitReject(xahLikeLimit, bid), null);
  });

  it('uses the AMM when the CLOB ask is worse than the pool', () => {
    const clobWorse = market({
      asks: [{ price: 0.0108, tok: 1_000_000, xrp: 10_800 }],
      bids: [{ price: 0.0090, tok: 1_000_000, xrp: 9_000 }],
    });
    const ask = quoteExecuteAsk(clobWorse, 50);
    const poolAsk = ammAsk(clobWorse);
    assert.ok(ask != null && poolAsk != null);
    assert.ok((ask as number) < 0.0108);
    assert.ok(Math.abs((ask as number) - (poolAsk as number)) < 0.0003);
    assert.equal(buyLimitReject(0.0102, 0.0108), null);
    assert.equal(buyLimitReject(0.0102, ask), null);
  });
});
