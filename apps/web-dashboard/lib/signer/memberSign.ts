import { Wallet } from 'xrpl';
import { loadMemberAutoConfig } from '@/lib/memberAuto';
import { decryptMemberSeed, loadMemberEnvelope } from '@/lib/signer/memberKey';
import { validateMemberSignedTx, type MemberTx } from '@/lib/signer/memberRules';

/**
 * Member automated signer. Phase 1 stays in shadow: this never submits.
 * The RegularKey may only sign OfferCreate / TrustSet for the member wallet.
 */
export async function prepareMemberSignature(opts: {
  memberId: string;
  wallet: string;
  tx: MemberTx;
}): Promise<
  | { ok: true; shadow: true; submitted: false; tx: MemberTx }
  | { ok: false; code: string }
> {
  const config = await loadMemberAutoConfig(opts.memberId);
  const check = validateMemberSignedTx(opts.tx, {
    wallet: opts.wallet,
    minTradeXrp: config.minTradeXrp,
    maxTradeXrp: config.maxTradeXrp,
  });
  if (!check.ok) return check;

  if (!config.regularKeyVerifiedAt || !config.regularKey) {
    return { ok: false, code: 'REGULAR_KEY_UNVERIFIED' };
  }

  const envelope = await loadMemberEnvelope(opts.memberId);
  if (!envelope || envelope.address !== config.regularKey) {
    return { ok: false, code: 'KEY_NOT_AUTHORIZED' };
  }

  const seed = decryptMemberSeed(opts.memberId, envelope);
  const signer = Wallet.fromSeed(seed);
  if (signer.address !== envelope.address) {
    return { ok: false, code: 'KEY_NOT_AUTHORIZED' };
  }

  return { ok: true, shadow: true, submitted: false, tx: { ...opts.tx, Account: opts.wallet } };
}
