import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { evaluateExit, netUnrealized } from './exits';
import { applyPeaks, normalizePeaks, peakRecordFor, prunePeaks } from './peaks';
import type { ClosedPosition, OpenPosition } from './types';

function xah(over: Partial<OpenPosition> = {}): OpenPosition {
  return {
    token: 'XAH',
    currency: 'XAH',
    issuer: 'rswh1fvyLqHizBS2awu1vs6QcmwTBd9qiv',
    qty: 12341.324932,
    entryPriceXrp: 0.04022548832765795,
    costBasisXrp: 496.435822,
    entryTime: '2026-12-22T14:08:02.000Z',
    timeStopUtc: '2026-12-23T02:08:02.000Z',
    stopLossPrice: 0.038013,
    takeProfitPrice: 0.042236,
    peakPriceXrp: null,
    peakExitValueXrp: null,
    breakevenActive: false,
    entryFeesAllocatedXrp: 0,
    ...over,
  };
}

function exitAt(position: OpenPosition, livePrice: number) {
  const liveExitValue = position.qty * livePrice;
  return evaluateExit({
    position,
    livePrice,
    liveExitValue,
    netUnrealized: netUnrealized({
      exitValue: liveExitValue,
      costBasis: position.costBasisXrp,
      entryFees: position.entryFeesAllocatedXrp,
    }),
    now: new Date('2026-12-24T18:00:00Z'),
  });
}

describe('desk peak lifecycle', () => {
  it('removes state.peaks[token] when that position is no longer open', () => {
    const peaks = {
      XAH: { peakPriceXrp: 0.040225, peakExitValueXrp: 450.14 },
      FUZZY: { peakPriceXrp: 0.012, peakExitValueXrp: 80 },
    };
    const next = prunePeaks(peaks, [xah({ token: 'FUZZY', currency: 'FUZZY', entryPriceXrp: 0.01, takeProfitPrice: 0.0105 })]);
    assert.equal(next.XAH, undefined);
    assert.equal(next.FUZZY.peakPriceXrp, 0.012);
  });

  it('resets the peak on a lower re-entry and does not flag trailing_stop', () => {
    const closedPeaks = prunePeaks(
      { XAH: { peakPriceXrp: 0.040225, peakExitValueXrp: 450.14 } },
      [],
    );
    assert.deepEqual(closedPeaks, {});

    const reentry = xah({
      qty: 11013,
      entryPriceXrp: 0.0227,
      costBasisXrp: 250,
      entryTime: '2026-12-24T16:00:00.000Z',
      timeStopUtc: '2026-12-25T04:00:00.000Z',
      stopLossPrice: 0.0227 * 0.945,
      takeProfitPrice: 0.0227 * 1.05,
    });
    const [opened] = applyPeaks([reentry], closedPeaks, [
      { token: 'XAH', closedAt: '2026-12-24T12:00:00.000Z' } satisfies ClosedPosition,
    ]);
    assert.equal(opened.peakPriceXrp, 0.0227);
    const ev = exitAt(opened, 0.0227);
    assert.equal(ev.exitTriggers.includes('trailing_stop'), false);
    assert.equal(ev.trailingArmed, false);
  });

  it('does not inherit a legacy peak without position identity onto a fresh lower entry', () => {
    const legacy = normalizePeaks({
      XAH: { peakPriceXrp: 0.040225, peakExitValueXrp: 450.14 },
    });
    const reentry = xah({
      qty: 11013,
      entryPriceXrp: 0.0227,
      costBasisXrp: 250,
      entryTime: '2026-12-24T16:00:00.000Z',
      timeStopUtc: '2026-12-25T04:00:00.000Z',
      stopLossPrice: 0.0227 * 0.945,
      takeProfitPrice: 0.0227 * 1.05,
    });
    const [opened] = applyPeaks([reentry], legacy, [], '2026-12-24T17:00:00.000Z');
    assert.equal(opened.peakPriceXrp, 0.0227);
    const ev = exitAt(opened, 0.0227);
    assert.equal(ev.peakPriceXrp, 0.0227);
    assert.equal(ev.exitDue, false);
    assert.equal(ev.exitTriggers.includes('trailing_stop'), false);
  });

  it('resets a stored peak whose position identity belongs to a previous fill', () => {
    const previous = peakRecordFor(xah(), 0.040225, 450.14);
    const reentry = xah({
      qty: 11013,
      entryPriceXrp: 0.0227,
      costBasisXrp: 250,
      entryTime: '2026-12-24T16:00:00.000Z',
      timeStopUtc: '2026-12-25T04:00:00.000Z',
      stopLossPrice: 0.0227 * 0.945,
      takeProfitPrice: 0.0227 * 1.05,
      entryTx: 'NEWFILLHASH',
    });
    const [opened] = applyPeaks([reentry], { XAH: previous });
    assert.equal(opened.peakPriceXrp, 0.0227);
    assert.equal(exitAt(opened, 0.0227).exitTriggers.includes('trailing_stop'), false);
  });

  it('keeps a continuing trade peak so an armed trail can still fire', () => {
    const open = xah({ peakPriceXrp: null });
    const saved = {
      XAH: {
        peakPriceXrp: 0.0414,
        peakExitValueXrp: 500,
        entryTime: open.entryTime,
        entryPriceXrp: open.entryPriceXrp,
      },
    };
    const [held] = applyPeaks([open], saved, [], '2026-12-22T18:00:00.000Z');
    assert.equal(held.peakPriceXrp, 0.0414);
    const trail = exitAt(held, 0.0409);
    assert.equal(trail.trailingArmed, true);
    assert.equal(trail.exitTriggers.includes('trailing_stop'), true);
  });

  it('reads legacy peak JSON that only has peakPriceXrp and peakExitValueXrp', () => {
    const book = normalizePeaks({
      xah: { peakPriceXrp: 0.040225, peakExitValueXrp: 450.14 },
    });
    assert.equal(book.XAH.peakPriceXrp, 0.040225);
    assert.equal(book.XAH.peakExitValueXrp, 450.14);
    assert.equal(book.XAH.positionId, null);
  });
});
