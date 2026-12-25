import { Client, Wallet } from 'xrpl';
import { getTrading } from '@/lib/tradingStore';
import { decryptSeed, type KeyEnvelope } from '@/lib/signer/key';
import { TRADING_WALLET, validate, type SignRequest } from '@/lib/signer/rules';
import { formatXrplIouValue } from '@/lib/xrplIou';

export async function submitOffer(opts: {
  token: string;
  currency: string;
  issuer: string;
  xrp: number;
  tokens: string;
  mode: SignRequest['mode'];
  source: SignRequest['source'];
  side?: 'buy' | 'sell';
}) {
  const side = opts.side || 'buy';
  const state = await getTrading('signer', { signingEnabled: false, keyAuthorized: false });
  const check = validate({
    kind: side === 'sell' ? 'exit' : 'entry',
    source: opts.source,
    mode: opts.mode,
    token: opts.token,
    amountXrp: opts.xrp,
    signingEnabled: state.signingEnabled === true,
  });
  if (!check.ok) return check;
  if (!state.keyAuthorized) return { ok: false as const, code: 'KEY_NOT_AUTHORIZED' };

  const envelope = (await getTrading('key_envelope', null)) as KeyEnvelope | null;
  if (!envelope) return { ok: false as const, code: 'KEY_NOT_AUTHORIZED' };

  const drops = String(Math.round(opts.xrp * 1_000_000));
  const tokenAmount = { currency: opts.currency, issuer: opts.issuer, value: formatXrplIouValue(opts.tokens, { roundDown: true }) };
  const client = new Client('wss://xrplcluster.com');
  try {
    await client.connect();
    const wallet = Wallet.fromSeed(decryptSeed(envelope));
    const prepared = await client.autofill({
      TransactionType: 'OfferCreate',
      Account: TRADING_WALLET,
      TakerPays: side === 'sell' ? drops : tokenAmount,
      TakerGets: side === 'sell' ? tokenAmount : drops,
      Flags: 131072,
    });
    const signed = wallet.sign(prepared);
    const submitted = await client.submitAndWait(signed.tx_blob);
    const meta = submitted.result.meta as { TransactionResult?: string } | string;
    const code = typeof meta === 'object' ? meta.TransactionResult || 'unknown' : 'unknown';
    return { ok: code === 'tesSUCCESS', hash: submitted.result.hash, result: code };
  } catch (e: unknown) {
    const message = e instanceof Error ? e.message : 'submit failed';
    return { ok: false as const, error: message };
  } finally {
    try { await client.disconnect(); } catch { /* already closed */ }
  }
}
