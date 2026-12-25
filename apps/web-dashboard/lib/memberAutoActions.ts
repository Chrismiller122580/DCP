import { loadDesk, validWallet } from '@/lib/publicDesk';
import {
  loadMemberAutoConfig,
  loadMemberStatus,
  publicMemberAutoConfig,
  saveMemberAutoConfig,
  type MemberAutoConfig,
  type MemberAutoMode,
} from '@/lib/memberAuto';
import { generateMemberEnvelope, loadMemberPublicKey } from '@/lib/signer/memberKey';
import { accountRegularKey } from '@/lib/ledgerAccount';
import { createXamanPayload, getXamanPayload } from '@/lib/xaman';
import type { Member } from '@/lib/publicDesk';
import {
  buildMemberFeeTopupTx,
  creditMemberFeeTopup,
  loadMemberFeeLedger,
  memberFeeTopupDestination,
  rememberMemberFeeTopup,
} from '@/lib/memberFees';
import { resolveMemberFeePct } from '@/lib/memberFeeRate';

function xamanCreds(desk: { xamanKey: string; xamanSecret: string }) {
  const key = desk.xamanKey || process.env.XAMAN_API_KEY || '';
  const secret = desk.xamanSecret || process.env.XAMAN_API_SECRET || '';
  return { key, secret, ready: !!(key && secret) };
}

export async function memberAutoSnapshot(member: Member) {
  const config = await loadMemberAutoConfig(member.id);
  const signer = await loadMemberPublicKey(member.id);
  const [status, fees] = await Promise.all([
    loadMemberStatus(member.id),
    loadMemberFeeLedger(member.id),
  ]);
  return {
    wallet: member.wallet,
    signer: {
      address: signer.address,
      publicKey: signer.publicKey,
      provisioned: !!signer.address,
    },
    config: publicMemberAutoConfig({ ...config, feeBalanceXrp: fees.balanceXrp, feePct: fees.feePct }),
    status,
    fees: {
      balanceXrp: fees.balanceXrp,
      feePct: fees.feePct,
      pendingTopup: fees.pendingTopup,
    },
  };
}

export async function provisionMemberSigner(member: Member) {
  if (!process.env.SIGNER_KEK) {
    return { ok: false as const, status: 500, error: 'SIGNER_KEK is not set on the server' };
  }
  const generated = await generateMemberEnvelope(member.id);
  const config = await loadMemberAutoConfig(member.id);
  const next = await saveMemberAutoConfig(member.id, {
    ...config,
    regularKey: generated.address,
    regularKeyVerifiedAt: config.regularKey === generated.address ? config.regularKeyVerifiedAt : null,
    enabled: config.regularKey === generated.address ? config.enabled : false,
  });
  return {
    ok: true as const,
    address: generated.address,
    publicKey: generated.publicKey,
    config: publicMemberAutoConfig(next),
  };
}

export async function createMemberRegularKeyPayload(member: Member, action: 'set' | 'revoke') {
  const desk = await loadDesk();
  const creds = xamanCreds(desk);
  if (!creds.ready) {
    return { ok: false as const, status: 503, error: 'Xaman signing is not connected yet.', code: 'XAMAN_NOT_CONFIGURED' };
  }

  if (action === 'set') {
    const signer = await loadMemberPublicKey(member.id);
    if (!signer.address) {
      return { ok: false as const, status: 409, error: 'Provision a RegularKey signer first.', code: 'SIGNER_NOT_PROVISIONED' };
    }
    const created = await createXamanPayload({
      key: creds.key,
      secret: creds.secret,
      txjson: {
        TransactionType: 'SetRegularKey',
        Account: member.wallet,
        RegularKey: signer.address,
      },
      submit: true,
      expireMinutes: 15,
      instruction: 'Authorize this DCP RegularKey on your wallet. You can revoke it later in Xaman.',
    });
    if (!created.ok) return { ok: false as const, status: 502, error: created.error };
    return { ok: true as const, action, url: created.payload.url, qr: created.payload.qr || null, uuid: created.payload.uuid, regularKey: signer.address };
  }

  const created = await createXamanPayload({
    key: creds.key,
    secret: creds.secret,
    txjson: {
      TransactionType: 'SetRegularKey',
      Account: member.wallet,
    },
    submit: true,
    expireMinutes: 15,
    instruction: 'Remove the DCP RegularKey from your wallet.',
  });
  if (!created.ok) return { ok: false as const, status: 502, error: created.error };

  const config = await loadMemberAutoConfig(member.id);
  await saveMemberAutoConfig(member.id, {
    ...config,
    enabled: false,
    mode: 'shadow',
    regularKeyVerifiedAt: null,
  });

  return { ok: true as const, action, url: created.payload.url, qr: created.payload.qr || null, uuid: created.payload.uuid, regularKey: null };
}

export async function verifyMemberRegularKey(member: Member) {
  const config = await loadMemberAutoConfig(member.id);
  const signer = await loadMemberPublicKey(member.id);
  if (!signer.address) {
    return { ok: false as const, status: 409, error: 'Provision a RegularKey signer first.', code: 'SIGNER_NOT_PROVISIONED', config: publicMemberAutoConfig(config) };
  }
  if (!validWallet(member.wallet)) {
    return { ok: false as const, status: 400, error: 'Member wallet is invalid.', config: publicMemberAutoConfig(config) };
  }

  let ledger: { funded: boolean; regularKey: string | null };
  try {
    ledger = await accountRegularKey(member.wallet);
  } catch {
    return { ok: false as const, status: 502, error: 'Could not read the wallet on the XRP Ledger.', code: 'LEDGER_UNAVAILABLE', config: publicMemberAutoConfig(config) };
  }

  const matched = ledger.regularKey === signer.address;
  const next = await saveMemberAutoConfig(member.id, {
    ...config,
    regularKey: signer.address,
    regularKeyVerifiedAt: matched ? new Date().toISOString() : null,
    enabled: matched ? config.enabled : false,
    mode: matched ? config.mode : 'shadow',
  });

  if (!matched) {
    return {
      ok: false as const,
      status: 409,
      error: ledger.funded
        ? 'On-ledger RegularKey does not match this desk signer yet.'
        : 'This wallet is not funded on the XRP Ledger yet.',
      code: ledger.funded ? 'REGULAR_KEY_MISMATCH' : 'ACCOUNT_NOT_FOUND',
      ledgerRegularKey: ledger.regularKey,
      expectedRegularKey: signer.address,
      config: publicMemberAutoConfig(next),
    };
  }

  return {
    ok: true as const,
    verified: true,
    regularKey: signer.address,
    verifiedAt: next.regularKeyVerifiedAt,
    config: publicMemberAutoConfig(next),
  };
}

export async function updateMemberAutoSettings(member: Member, body: Record<string, unknown>) {
  const config = await loadMemberAutoConfig(member.id);
  const next: MemberAutoConfig = { ...config };

  if (body.minTradeXrp != null) next.minTradeXrp = Number(body.minTradeXrp);
  if (body.maxTradeXrp != null) next.maxTradeXrp = Number(body.maxTradeXrp);
  next.feePct = resolveMemberFeePct(config.feePct);
  next.feeModel = 'prepaid';

  if (typeof body.enabled === 'boolean') {
    if (body.enabled) {
      const verified = await verifyMemberRegularKey(member);
      if (!verified.ok) {
        return {
          ok: false as const,
          status: verified.status,
          error: verified.error,
          code: verified.code,
          config: verified.config,
        };
      }
      next.regularKey = verified.regularKey;
      next.regularKeyVerifiedAt = verified.verifiedAt;
      next.enabled = true;
    } else {
      next.enabled = false;
    }
  }

  if (typeof body.mode === 'string') {
    const requested = body.mode as MemberAutoMode;
    if (requested !== 'shadow' && requested !== 'live') {
      return { ok: false as const, status: 400, error: 'Mode must be shadow or live.', code: 'MODE_INVALID', config: publicMemberAutoConfig(config) };
    }
    if (requested === 'live') {
      const verified = await verifyMemberRegularKey(member);
      if (!verified.ok) {
        return {
          ok: false as const,
          status: verified.status,
          error: 'Live mode needs a verified on-ledger RegularKey.',
          code: verified.code || 'REGULAR_KEY_UNVERIFIED',
          config: verified.config,
        };
      }
      next.regularKey = verified.regularKey;
      next.regularKeyVerifiedAt = verified.verifiedAt;
      next.mode = 'live';
    } else {
      next.mode = 'shadow';
    }
  }

  const saved = await saveMemberAutoConfig(member.id, next);
  return { ok: true as const, config: publicMemberAutoConfig(saved) };
}

export async function createMemberFeeTopupPayload(member: Member, xrp: number) {
  const desk = await loadDesk();
  const creds = xamanCreds(desk);
  if (!creds.ready) {
    return { ok: false as const, status: 503, error: 'Xaman signing is not connected yet.', code: 'XAMAN_NOT_CONFIGURED' };
  }
  let feeWallet: string;
  try {
    feeWallet = await memberFeeTopupDestination();
  } catch (e) {
    return {
      ok: false as const,
      status: 503,
      error: e instanceof Error ? e.message : 'Prepaid fee wallet is not configured.',
      code: 'FEE_WALLET_UNCONFIGURED',
    };
  }
  let txjson;
  try {
    txjson = buildMemberFeeTopupTx({ wallet: member.wallet, feeWallet, xrp });
  } catch (e) {
    return { ok: false as const, status: 400, error: e instanceof Error ? e.message : 'Invalid top-up amount.' };
  }
  const created = await createXamanPayload({
    key: creds.key,
    secret: creds.secret,
    txjson,
    submit: true,
    expireMinutes: 15,
    instruction: 'Approve this prepaid auto-trade fee top-up in Xaman. The automated signer cannot send payments.',
  });
  if (!created.ok) return { ok: false as const, status: 502, error: created.error };
  await rememberMemberFeeTopup(member.id, created.payload.uuid, Number(xrp));
  return {
    ok: true as const,
    url: created.payload.url,
    qr: created.payload.qr || null,
    uuid: created.payload.uuid,
    xrp: Number(xrp),
    feeWallet,
    txjson,
  };
}

export async function confirmMemberFeeTopup(member: Member, uuid: string) {
  const desk = await loadDesk();
  const creds = xamanCreds(desk);
  if (!creds.ready) {
    return { ok: false as const, status: 503, error: 'Xaman signing is not connected yet.', code: 'XAMAN_NOT_CONFIGURED' };
  }
  const payload = await getXamanPayload({ key: creds.key, secret: creds.secret, uuid });
  if (!payload.ok) return { ok: false as const, status: 502, error: payload.error };
  if (!payload.status.resolved) {
    return { ok: true as const, pending: true, signed: false };
  }
  if (!payload.status.signed) {
    return { ok: false as const, status: 409, error: 'The prepaid top-up was not signed.', code: 'TOPUP_UNSIGNED' };
  }
  const credited = await creditMemberFeeTopup({
    memberId: member.id,
    wallet: member.wallet,
    signedAccount: payload.status.account,
    uuid,
    txHash: payload.status.hex,
  });
  if (!credited.ok) {
    return { ok: false as const, status: 409, error: credited.error, code: credited.code };
  }
  return { ok: true as const, pending: false, credited: credited.credited, fees: credited.ledger };
}
