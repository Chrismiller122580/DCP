import { Client, Wallet } from 'xrpl';
import { canMemberLiveSubmit, loadMemberAutoConfig } from '@/lib/memberAuto';
import { accountRegularKey } from '@/lib/ledgerAccount';
import { decryptMemberSeed, loadMemberEnvelope } from '@/lib/signer/memberKey';
import { roundMemberOfferCreate, validateMemberSignedTx, type MemberTx } from '@/lib/signer/memberRules';

export type MemberSubmitResult =
  | { ok: true; shadow: boolean; submitted: boolean; hash?: string; result?: string; tx: MemberTx }
  | { ok: false; shadow?: boolean; submitted?: boolean; hash?: string; result?: string; tx?: MemberTx; code: string; error?: string };

type SubmitImpl = (opts: { wallet: string; seed: string; tx: MemberTx }) => Promise<{ hash?: string; result: string }>;

async function defaultSubmit(opts: { wallet: string; seed: string; tx: MemberTx }) {
  const client = new Client('wss://xrplcluster.com');
  try {
    await client.connect();
    const signer = Wallet.fromSeed(opts.seed);
    const prepared = await client.autofill({
      ...opts.tx,
      Account: opts.wallet,
    } as never);
    const signed = signer.sign(prepared);
    const submitted = await client.submitAndWait(signed.tx_blob);
    const meta = submitted.result.meta as { TransactionResult?: string } | string;
    const result = typeof meta === 'object' ? meta.TransactionResult || 'unknown' : 'unknown';
    return { hash: submitted.result.hash, result };
  } finally {
    try { await client.disconnect(); } catch { /* already closed */ }
  }
}

let submitImpl: SubmitImpl = defaultSubmit;

export function setMemberSubmitForTests(next: SubmitImpl | null) {
  submitImpl = next || defaultSubmit;
}

async function authorizeMemberTx(opts: {
  memberId: string;
  wallet: string;
  tx: MemberTx;
}): Promise<
  | { ok: true; tx: MemberTx; seed: string; configMode: 'shadow' | 'live'; liveReady: boolean }
  | { ok: false; code: string }
> {
  const config = await loadMemberAutoConfig(opts.memberId);
  const rounded = roundMemberOfferCreate({ ...opts.tx, Account: opts.wallet });
  const check = validateMemberSignedTx(rounded, {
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

  let ledgerKey: string | null = null;
  try {
    const ledger = await accountRegularKey(opts.wallet);
    ledgerKey = ledger.regularKey;
  } catch {
    if (config.mode === 'live' && config.enabled) {
      return { ok: false, code: 'LEDGER_UNAVAILABLE' };
    }
  }

  const liveReady = canMemberLiveSubmit(config, ledgerKey, envelope.address);
  return { ok: true, tx: rounded, seed, configMode: config.mode, liveReady };
}

/**
 * Member automated signer. Shadow mode validates and never submits.
 * Live mode submits only after enabled + live + on-ledger RegularKey match.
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
  const authorized = await authorizeMemberTx(opts);
  if (!authorized.ok) return authorized;
  return { ok: true, shadow: true, submitted: false, tx: authorized.tx };
}

export async function submitMemberTx(opts: {
  memberId: string;
  wallet: string;
  tx: MemberTx;
}): Promise<MemberSubmitResult> {
  const authorized = await authorizeMemberTx(opts);
  if (!authorized.ok) return authorized;

  if (!authorized.liveReady) {
    return { ok: true, shadow: true, submitted: false, tx: authorized.tx };
  }

  try {
    const submitted = await submitImpl({ wallet: opts.wallet, seed: authorized.seed, tx: authorized.tx });
    if (submitted.result !== 'tesSUCCESS') {
      return {
        ok: false,
        shadow: false,
        submitted: false,
        hash: submitted.hash,
        result: submitted.result,
        tx: authorized.tx,
        code: submitted.result || 'SUBMIT_FAILED',
      };
    }
    return {
      ok: true,
      shadow: false,
      submitted: true,
      hash: submitted.hash,
      result: submitted.result,
      tx: authorized.tx,
    };
  } catch (e: unknown) {
    return { ok: false, code: 'SUBMIT_FAILED', error: e instanceof Error ? e.message : 'submit failed' };
  }
}
