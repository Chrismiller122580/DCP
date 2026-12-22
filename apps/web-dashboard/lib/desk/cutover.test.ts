import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { dismissedSkipReason, freshDismissedNames, isDismissedToken } from './dismissed';
import { evaluateExit, netUnrealized } from './exits';
import { parseLedgerActivity } from './ledger';
import { deskModeFromEnv } from './mode';
import { attachLedgerEntryTimes, normalizeOpen, partialFillsFromStatus, resolveEntryTime } from './positions';
import { dailyRealizedPnl } from './realized';
import { TRADING_WALLET } from './rules';
import type { OpenPosition } from './types';

const PHNIX_CURRENCY = '50484E4958000000000000000000000000000000';
const PHNIX_ISSUER = 'rDFXbW2ZZCG5WgPtqwNiA2xZokLMm9ivmN';
const PHNIX_TX = 'AB8AF3D8124F836267F12A6422C2DACC9C071919ABAD4ED2EC3F6DFB1AC15673';

function ripple(currency: string, issuer: string, value: string, prev: string) {
  return {
    ModifiedNode: {
      LedgerEntryType: 'RippleState',
      FinalFields: {
        Balance: { currency, issuer: 'rrrrrrrrrrrrrrrrrrrrBZbvji', value },
        HighLimit: { issuer: TRADING_WALLET },
        LowLimit: { issuer },
      },
      PreviousFields: {
        Balance: { currency, issuer: 'rrrrrrrrrrrrrrrrrrrrBZbvji', value: prev },
      },
    },
  };
}

function accountRoot(prevDrops: number, nextDrops: number) {
  return {
    ModifiedNode: {
      LedgerEntryType: 'AccountRoot',
      FinalFields: { Account: TRADING_WALLET, Balance: String(nextDrops) },
      PreviousFields: { Balance: String(prevDrops) },
    },
  };
}

function offerTx(opts: {
  hash: string;
  date: number;
  xrpDelta: number;
  tokenDelta: number;
  startTokens: number;
  startDrops: number;
}) {
  const nextTokens = opts.startTokens + opts.tokenDelta;
  const nextDrops = opts.startDrops + Math.round(opts.xrpDelta * 1e6);
  // HighLimit is the trading wallet, so sign = -1. Token increase means Final < Previous.
  const prevTok = opts.startTokens;
  const finalTok = prevTok - opts.tokenDelta;
  return {
    meta: {
      TransactionResult: 'tesSUCCESS',
      AffectedNodes: [
        accountRoot(opts.startDrops, nextDrops),
        ripple(PHNIX_CURRENCY, PHNIX_ISSUER, String(finalTok), String(prevTok)),
      ],
    },
    tx: {
      TransactionType: 'OfferCreate',
      Account: TRADING_WALLET,
      date: opts.date,
      hash: opts.hash,
    },
  };
}

describe('time-stop ageHours from time_stop_utc / entry_time', () => {
  it('derives entry time from time_stop_utc when entry_time is missing', () => {
    const times = resolveEntryTime({ time_stop_utc: '2026-12-23T02:08:02Z' });
    assert.equal(times.timeStopUtc, '2026-12-23T02:08:02.000Z');
    assert.equal(times.entryTime, '2026-12-22T14:08:02.000Z');
  });

  it('prefers entry_time / opened_at over the time stop', () => {
    const fromEntry = resolveEntryTime({
      entry_time: '2026-12-22T10:00:00Z',
      time_stop_utc: '2026-12-23T02:08:02Z',
    });
    assert.equal(fromEntry.entryTime, '2026-12-22T10:00:00.000Z');
    const fromOpened = resolveEntryTime({ opened_at: '2026-12-22T11:00:00Z' });
    assert.equal(fromOpened.entryTime, '2026-12-22T11:00:00.000Z');
  });

  it('normalizes production positions that only have time_stop_utc and reports numeric ageHours', () => {
    const open = normalizeOpen([
      {
        token: 'XAH',
        amount: 12341.324932,
        issuer: 'rswh1fvyLqHizBS2awu1vs6QcmwTBd9qiv',
        currency: 'XAH',
        status: 'open',
        entry_price_xrp: 0.04022548832765795,
        cost_basis_xrp: 496.435822,
        time_stop_utc: '2026-12-23T02:08:02Z',
        stop_loss_price: 0.03700744926144531,
        take_profit_price: 0.04260683723665529,
      },
    ]);
    assert.equal(open.length, 1);
    assert.equal(open[0].entryTime, '2026-12-22T14:08:02.000Z');
    const ev = evaluateExit({
      position: open[0],
      livePrice: 0.03978,
      liveExitValue: 490.96,
      netUnrealized: -5.47,
      now: new Date('2026-12-22T15:40:31Z'),
    });
    assert.equal(typeof ev.ageHours, 'number');
    assert.ok((ev.ageHours || 0) > 1.5 && (ev.ageHours || 0) < 1.6);
    assert.equal(ev.timeStopState, 'before_12h');
  });

  it('fires the 12h smart time stop from time_stop_utc alone', () => {
    const position: OpenPosition = {
      token: 'PHNIX',
      currency: PHNIX_CURRENCY,
      issuer: PHNIX_ISSUER,
      qty: 1000,
      entryPriceXrp: 1,
      costBasisXrp: 100,
      entryTime: null,
      timeStopUtc: '2026-12-22T12:00:00Z',
      stopLossPrice: 0.92,
      takeProfitPrice: 1.2,
      peakPriceXrp: 1,
      peakExitValueXrp: 100,
      breakevenActive: false,
      entryFeesAllocatedXrp: 0,
    };
    const flat = evaluateExit({
      position,
      livePrice: 0.99,
      liveExitValue: 99,
      netUnrealized: netUnrealized({ exitValue: 99, costBasis: 100, entryFees: 0 }),
      now: new Date('2026-12-22T12:00:00Z'),
    });
    assert.equal(typeof flat.ageHours, 'number');
    assert.ok((flat.ageHours || 0) >= 12);
    assert.ok(flat.exitTriggers.includes('smart_time_stop'));
    const cap = evaluateExit({
      position,
      livePrice: 1.03,
      liveExitValue: 103,
      netUnrealized: 2.5,
      now: new Date('2026-12-23T00:00:00Z'),
    });
    assert.ok(cap.exitTriggers.includes('smart_time_stop_24h_cap'));
  });

  it('falls back to the ledger lot open time when neither entry_time nor time_stop_utc is present', () => {
    const open = normalizeOpen([
      {
        token: 'PHNIX',
        amount: 10,
        issuer: PHNIX_ISSUER,
        currency: PHNIX_CURRENCY,
        entry_price_xrp: 0.1,
        cost_basis_xrp: 1,
      },
    ]);
    assert.equal(open[0].entryTime, null);
    const attached = attachLedgerEntryTimes(open, {
      PHNIX: { openedAt: '2026-12-22T10:09:10.000Z' },
    });
    assert.equal(attached[0].entryTime, '2026-12-22T10:09:10.000Z');
    assert.equal(attached[0].timeStopUtc, '2026-12-22T22:09:10.000Z');
  });
});

describe('dismissed list filtering', () => {
  it('loads fresh dismissed names case-insensitively and ignores expired rows', () => {
    const now = Date.parse('2026-12-22T15:00:00Z');
    const names = freshDismissedNames(
      [
        { token: 'fuzzy', at: '2026-12-22T14:00:00Z' },
        { token: 'ARMY', at: '2026-12-20T14:00:00Z' },
        { token: 'SEAL', at: '2026-12-22T10:00:00Z' },
      ],
      now,
    );
    assert.equal(names.has('FUZZY'), true);
    assert.equal(names.has('SEAL'), true);
    assert.equal(names.has('ARMY'), false);
    assert.equal(isDismissedToken('Fuzzy', 'FUZZY', names), true);
    assert.equal(isDismissedToken('PHNIX', PHNIX_CURRENCY, names), false);
    assert.match(dismissedSkipReason('fuzzy'), /dismissed: FUZZY/);
  });
});

describe('daily realized P&L includes partial and ledger sells', () => {
  const buyDate = 851249350; // 2026-12-22T10:09:10Z
  const sellDate = 851264170; // 2026-12-22T14:16:10Z
  const startDrops = 2_000_000_000;
  const buy = offerTx({
    hash: '81F3C20EBD95AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA',
    date: buyDate,
    xrpDelta: -73.94309,
    tokenDelta: 12494537.382482,
    startTokens: 0,
    startDrops,
  });
  const sell = offerTx({
    hash: PHNIX_TX,
    date: sellDate,
    xrpDelta: 64.234405,
    tokenDelta: -11634969.433896,
    startTokens: 12494537.382482,
    startDrops: startDrops - 73943090,
  });
  // account_tx is newest-first
  const ledger = parseLedgerActivity([sell, buy]);

  it('reconstructs the PHNIX partial sale realized loss from ledger inventory', () => {
    assert.equal(ledger.fills.length, 1);
    assert.equal(ledger.fills[0].token, 'PHNIX');
    assert.ok(Math.abs(ledger.fills[0].pnl - -4.621722) < 0.001);
    assert.ok(ledger.lots.PHNIX.qty > 859000 && ledger.lots.PHNIX.qty < 860000);
    assert.equal(ledger.lots.PHNIX.openedAt, '2026-12-22T10:09:10.000Z');
  });

  it('counts status partial exits and does not double-count the same ledger tx', () => {
    const now = new Date('2026-12-22T18:00:00Z');
    const status = {
      goal: {
        partial_exits_counted: [
          {
            at: '2026-12-22T14:16:10Z',
            tx: PHNIX_TX,
            token: 'PHNIX',
            realized_pnl_net_xrp: -4.621722,
          },
        ],
      },
    };
    const partials = partialFillsFromStatus(status);
    assert.equal(partials.length, 1);
    const realized = dailyRealizedPnl({
      now,
      closed: [
        {
          token: 'XAH',
          closedAt: '2026-12-21T13:45:20Z',
          exitReason: 'take_profit',
          realizedPnlNetXrp: 1.25,
        },
      ],
      storedPos: [],
      storedStatus: status,
      ledgerFills: ledger.fills,
    });
    assert.ok(Math.abs(realized - -4.621722) < 0.001);
  });

  it('includes a closed position realized today and a ledger-only sell without a status partial', () => {
    const now = new Date('2026-12-22T18:00:00Z');
    const realized = dailyRealizedPnl({
      now,
      closed: [
        {
          token: 'EVR',
          closedAt: '2026-12-22T16:00:00Z',
          exitReason: 'stop_loss',
          realizedPnlNetXrp: -10,
        },
      ],
      storedPos: [],
      storedStatus: {},
      ledgerFills: ledger.fills,
    });
    assert.ok(Math.abs(realized - (-10 + ledger.fills[0].pnl)) < 0.001);
  });
});

describe('DESK_MODE default', () => {
  it('stays shadow unless DESK_MODE is exactly live', () => {
    assert.equal(deskModeFromEnv(undefined), 'shadow');
    assert.equal(deskModeFromEnv(''), 'shadow');
    assert.equal(deskModeFromEnv('shadow'), 'shadow');
    assert.equal(deskModeFromEnv('paper'), 'shadow');
    assert.equal(deskModeFromEnv('LIVE'), 'live');
    assert.equal(deskModeFromEnv(' live '), 'live');
  });
});
