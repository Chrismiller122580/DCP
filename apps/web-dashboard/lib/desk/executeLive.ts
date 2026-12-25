import { Client, Wallet } from 'xrpl';
import { getTrading } from '@/lib/tradingStore';
import { decryptSeed, type KeyEnvelope } from '@/lib/signer/key';
import { validate, TRADING_WALLET } from '@/lib/signer/rules';
import { loadSwitches } from '@/lib/trading/switches';
import { resolveDeskMode } from './mode';
import { LEVEL5 } from './rules';
import { loadMarket } from './rpc';
import { evaluateSellGuard } from './sellGuard';
import { formatXrplIouValue } from '../xrplIou';

export type LiveSubmit = { ok: boolean; hash?: string; result?: string; code?: string; error?: string };

async function liveSubmitGuard(): Promise<LiveSubmit | null> {
  const mode = await resolveDeskMode();
  if (mode !== 'live') return { ok: false, code: 'SHADOW_MODE' };
  const switches = await loadSwitches();
  if (!switches.bot) return { ok: false, code: 'BOT_TRADING_OFF' };
  return null;
}

async function signerReady() {
  const state = await getTrading('signer', { signingEnabled: false, keyAuthorized: false, mode: 'auto' });
  return state as { signingEnabled?: boolean; keyAuthorized?: boolean; mode?: string };
}

export async function submitDeskOffer(opts: {
  side: 'buy' | 'sell';
  token: string;
  currency: string;
  issuer: string;
  xrp: number;
  tokens: string;
  source: 'desk_entry' | 'desk_exit_rule' | 'panel_buy' | 'panel_sell';
  exitReason?: string | string[] | null;
  costBasisXrp?: number | null;
  qty?: number | null;
  stopLossPrice?: number | null;
}): Promise<LiveSubmit> {
  const blocked = await liveSubmitGuard();
  if (blocked) return blocked;
  const state = await signerReady();
  const check = validate({
    kind: opts.side === 'sell' ? 'exit' : 'entry',
    source: opts.source,
    mode: (state.mode as 'auto' | 'exits_only' | 'paused') || 'auto',
    token: opts.token,
    amountXrp: opts.xrp,
    signingEnabled: state.signingEnabled === true,
  });
  if (!check.ok) return check;
  if (!state.keyAuthorized) return { ok: false, code: 'KEY_NOT_AUTHORIZED' };

  if (opts.side === 'buy') {
    if (opts.xrp > LEVEL5.maxPositionXrp) {
      return { ok: false, code: 'TRADE_TOO_LARGE', error: `buy ${opts.xrp} XRP over ${LEVEL5.maxPositionXrp}` };
    }
    const market = await loadMarket(opts.currency, opts.issuer);
    const ask = market.asks[0]?.price ?? market.spot;
    const limit = Number(opts.tokens) > 0 ? opts.xrp / Number(opts.tokens) : Infinity;
    if (!(ask > 0) || limit > ask * LEVEL5.entryLimitAskCap) {
      return { ok: false, code: ask > 0 ? 'OVERPAY' : 'NO_ASK', error: `limit ${limit} vs ask ${ask} cap ${LEVEL5.entryLimitAskCap}` };
    }
  }

  if (opts.side === 'sell') {
    const tokens = Number(opts.tokens);
    const bag = Number(opts.qty);
    const cost = Number(opts.costBasisXrp);
    const slice = bag > 0 && cost > 0 && tokens > 0 ? cost * (tokens / bag) : cost > 0 ? cost : 0;
    const limit = tokens > 0 ? opts.xrp / tokens : null;
    const sell = evaluateSellGuard({
      proceedsXrp: opts.xrp,
      costSliceXrp: slice,
      limitPrice: limit,
      stopLossPrice: opts.stopLossPrice ?? null,
      exitReason: opts.exitReason,
      body: { exitReason: opts.exitReason, source: opts.source },
    });
    if (!sell.ok) return { ok: false, code: sell.code, error: `${sell.code} loss ${sell.lossPct.toFixed(2)}%` };
  }

  const envelope = (await getTrading('key_envelope', null)) as KeyEnvelope | null;
  if (!envelope) return { ok: false, code: 'KEY_NOT_AUTHORIZED' };

  const drops = String(Math.round(opts.xrp * 1_000_000));
  const tokenAmount = { currency: opts.currency, issuer: opts.issuer, value: formatXrplIouValue(opts.tokens, { roundDown: true }) };
  const client = new Client('wss://xrplcluster.com');
  try {
    await client.connect();
    const wallet = Wallet.fromSeed(decryptSeed(envelope));
    const prepared = await client.autofill({
      TransactionType: 'OfferCreate',
      Account: TRADING_WALLET,
      TakerPays: opts.side === 'sell' ? drops : tokenAmount,
      TakerGets: opts.side === 'sell' ? tokenAmount : drops,
      Flags: 655360,
    });
    const signed = wallet.sign(prepared);
    const submitted = await client.submitAndWait(signed.tx_blob);
    const meta = submitted.result.meta as { TransactionResult?: string } | string;
    const code = typeof meta === 'object' ? meta.TransactionResult || 'unknown' : 'unknown';
    return { ok: code === 'tesSUCCESS', hash: submitted.result.hash, result: code };
  } catch (e: unknown) {
    return { ok: false, error: e instanceof Error ? e.message : 'submit failed' };
  } finally {
    try {
      await client.disconnect();
    } catch {
      /* already closed */
    }
  }
}

export async function submitDeskTrustSet(opts: { currency: string; issuer: string; token: string }): Promise<LiveSubmit> {
  const blocked = await liveSubmitGuard();
  if (blocked) return blocked;
  const state = await signerReady();
  const check = validate({
    kind: 'trustset_add',
    source: 'desk_entry',
    mode: (state.mode as 'auto' | 'exits_only' | 'paused') || 'auto',
    token: opts.token,
    signingEnabled: state.signingEnabled === true,
  });
  if (!check.ok) return check;
  if (!state.keyAuthorized) return { ok: false, code: 'KEY_NOT_AUTHORIZED' };
  const envelope = (await getTrading('key_envelope', null)) as KeyEnvelope | null;
  if (!envelope) return { ok: false, code: 'KEY_NOT_AUTHORIZED' };
  const client = new Client('wss://xrplcluster.com');
  try {
    await client.connect();
    const wallet = Wallet.fromSeed(decryptSeed(envelope));
    const prepared = await client.autofill({
      TransactionType: 'TrustSet',
      Account: TRADING_WALLET,
      LimitAmount: { currency: opts.currency, issuer: opts.issuer, value: '1000000000' },
      Flags: 131072,
    });
    const signed = wallet.sign(prepared);
    const submitted = await client.submitAndWait(signed.tx_blob);
    const meta = submitted.result.meta as { TransactionResult?: string } | string;
    const code = typeof meta === 'object' ? meta.TransactionResult || 'unknown' : 'unknown';
    return { ok: code === 'tesSUCCESS', hash: submitted.result.hash, result: code };
  } catch (e: unknown) {
    return { ok: false, error: e instanceof Error ? e.message : 'submit failed' };
  } finally {
    try {
      await client.disconnect();
    } catch {
      /* already closed */
    }
  }
}
