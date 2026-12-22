import { LEVEL5 } from './rules';

export function netRealized(opts: { proceeds: number; cost: number; fees: number }): number {
  return round(opts.proceeds - opts.cost - opts.fees, 6);
}

export function feeAwareUnrealized(opts: {
  exitValue: number;
  cost: number;
  entryFees: number;
}): number {
  const estExit = opts.exitValue * (LEVEL5.xamanFeePctPerSide / 100) + LEVEL5.networkFeeXrp;
  return round(opts.exitValue - opts.cost - opts.entryFees - estExit, 6);
}

export function spendableXrp(balance: number, ownerCount: number): number {
  return balance - (1 + 0.2 * ownerCount);
}

function round(n: number, d: number) {
  const p = 10 ** d;
  return Math.round(n * p) / p;
}
