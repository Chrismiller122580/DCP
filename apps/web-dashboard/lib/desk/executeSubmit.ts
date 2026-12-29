import { Wallet, hashes } from 'xrpl';
import { TRADING_WALLET } from '@/lib/signer/rules';
import { decryptSeed, type KeyEnvelope } from '@/lib/signer/key';
import { accountInfo, currentLedger, lookupTx, openLedgerFeeDrops, XRPL_RPCS } from './rpc';
import { isXrplBusy } from '@/lib/xrplRpc';

export type ExecuteSubmitResult = {
  ok: boolean;
  hash?: string;
  result?: string;
  error?: string;
};

function txResultCode(tx: Record<string, unknown> | null): string | null {
  if (!tx) return null;
  const meta = tx.meta;
  if (meta && typeof meta === 'object' && 'TransactionResult' in meta) {
    const code = (meta as { TransactionResult?: unknown }).TransactionResult;
    if (typeof code === 'string' && code) return code;
  }
  if (typeof tx.TransactionResult === 'string') return tx.TransactionResult;
  return null;
}

function validatedResult(tx: Record<string, unknown> | null): ExecuteSubmitResult | null {
  if (!tx || tx.validated !== true) return null;
  const code = txResultCode(tx) || 'unknown';
  const hash = typeof tx.hash === 'string' ? tx.hash : undefined;
  return { ok: code === 'tesSUCCESS', hash, result: code };
}

async function waitForValidated(hash: string, attempts = 12): Promise<ExecuteSubmitResult | null> {
  for (let i = 0; i < attempts; i++) {
    const found = validatedResult(await lookupTx(hash));
    if (found) return found;
    await new Promise((resolve) => setTimeout(resolve, 400 * (i + 1)));
  }
  return validatedResult(await lookupTx(hash));
}

async function postSubmit(url: string, txBlob: string): Promise<Record<string, unknown>> {
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ method: 'submit', params: [{ tx_blob: txBlob }] }),
    cache: 'no-store',
    signal: AbortSignal.timeout(20000),
  });
  const data = await res.json().catch(() => ({}));
  return ((data?.result || data) ?? {}) as Record<string, unknown>;
}

/**
 * Submit the already-signed blob. A busy/quota response is ambiguous, so the
 * caller must look up the hash before any second submit of that same blob.
 */
async function submitBlobOnce(txBlob: string): Promise<Record<string, unknown>> {
  let last: Record<string, unknown> | null = null;
  for (const url of XRPL_RPCS) {
    try {
      const result = await postSubmit(url, txBlob);
      last = result;
      if (result.status === 'error' && isXrplBusy(result.error || result.error_message || result)) {
        return result;
      }
      if (result.engine_result || result.tx_json || result.engine_result_message) return result;
    } catch (error) {
      last = { status: 'error', error: error instanceof Error ? error.message : String(error) };
    }
  }
  return last || { status: 'error', error: 'submit failed' };
}

/**
 * Sign and submit once. If the submit result is ambiguous, look up the hash
 * and return the validated ledger result. Never signs or submits a second tx.
 */
export async function submitExecuteTx(tx: Record<string, unknown>, envelope: KeyEnvelope): Promise<ExecuteSubmitResult> {
  const wallet = Wallet.fromSeed(decryptSeed(envelope));
  const info = await accountInfo();
  const ledger = await currentLedger();
  const fee = await openLedgerFeeDrops();
  const prepared = {
    ...tx,
    Account: TRADING_WALLET,
    Sequence: info.sequence,
    Fee: fee,
    LastLedgerSequence: ledger + 20,
    SigningPubKey: wallet.publicKey,
  };
  const signed = wallet.sign(prepared as Parameters<Wallet['sign']>[0]);
  const hash = signed.hash || hashes.hashSignedTx(signed.tx_blob);

  let submitResult: Record<string, unknown> | null = null;
  let submitError: unknown;
  try {
    submitResult = await submitBlobOnce(signed.tx_blob);
  } catch (error) {
    submitError = error;
  }

  const engine = typeof submitResult?.engine_result === 'string' ? submitResult.engine_result : null;
  const submitBusy = Boolean(
    submitError ||
      (submitResult && (submitResult.status === 'error' || isXrplBusy(submitResult.error || submitResult.error_message || submitResult))),
  );
  if (submitBusy) {
    const looked = validatedResult(await lookupTx(hash));
    if (looked) return looked;
  }
  if (engine && engine !== 'tesSUCCESS' && engine !== 'terQUEUED' && !engine.startsWith('ter')) {
    const looked = validatedResult(await lookupTx(hash));
    if (looked) return looked;
    return { ok: false, hash, result: engine, error: String(submitResult?.engine_result_message || engine) };
  }

  const waited = await waitForValidated(hash);
  if (waited) return waited;

  const looked = validatedResult(await lookupTx(hash));
  if (looked) return looked;

  if (submitError) {
    const message = submitError instanceof Error ? submitError.message : String(submitError);
    return { ok: false, hash, error: message };
  }
  return {
    ok: false,
    hash,
    result: engine || undefined,
    error: String(submitResult?.error_message || submitResult?.error || submitResult?.engine_result_message || 'submit status unknown'),
  };
}
