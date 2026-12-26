import { getTrading } from '@/lib/tradingStore';
import { loadDesk, publicMember, type Member } from '@/lib/publicDesk';
import { safeMemberId } from '@/lib/ids';
import {
  defaultMemberAutoConfig,
  memberStatusKey,
  peekMemberAutoConfig,
  saveMemberAutoConfig,
  type MemberAutoMode,
} from '@/lib/memberAuto';
import {
  defaultMemberFeeLedger,
  memberFeesKey,
  normalizeMemberFeeLedger,
} from '@/lib/memberFees';
import { loadMemberPublicKey } from '@/lib/signer/memberKey';
import {
  createMemberRegularKeyPayload,
  provisionMemberSigner,
  verifyMemberRegularKey,
} from '@/lib/memberAutoActions';

export type AdminMemberOnboarding = {
  id: string;
  name: string;
  email: string;
  wallet: string;
  code: string;
  referredBy: string | null;
  createdAt: string;
  signer: { provisioned: boolean; address: string | null };
  regularKeyVerifiedAt: string | null;
  autoTrade: { enabled: boolean; mode: MemberAutoMode };
  lastScan: { decision: string | null; at: string | null; scanCount: number };
  fees: { balanceXrp: number; feePct: number };
};

const SECRET_KEYS = ['ct', 'iv', 'tag', 'seed', 'envelope', 'privateKey', 'kek', 'token'] as const;

export function adminPayloadHasSecrets(value: unknown): boolean {
  if (!value || typeof value !== 'object') return false;
  if (Array.isArray(value)) return value.some(adminPayloadHasSecrets);
  const row = value as Record<string, unknown>;
  for (const key of SECRET_KEYS) {
    if (key in row && row[key] != null && row[key] !== '') return true;
  }
  return Object.values(row).some(adminPayloadHasSecrets);
}

const ARMING_DECISIONS = new Set(['disabled', 'armed-shadow', 'armed-live']);

async function peekMemberScan(memberId: string): Promise<{ decision: string | null; at: string | null; scanCount: number }> {
  const saved = await getTrading(memberStatusKey(memberId), null);
  if (!saved || typeof saved !== 'object') return { decision: null, at: null, scanCount: 0 };
  const scanCount = Number.isFinite(Number(saved.scanCount)) ? Number(saved.scanCount) : 0;
  const decision = typeof saved.lastDecision === 'string' ? saved.lastDecision : null;
  const scanned = scanCount > 0 || (!!decision && !ARMING_DECISIONS.has(decision));
  return {
    decision: scanned ? decision : null,
    at: scanned && typeof saved.at === 'string' ? saved.at : null,
    scanCount,
  };
}

async function peekMemberFees(memberId: string): Promise<{ balanceXrp: number; feePct: number }> {
  const saved = await getTrading(memberFeesKey(memberId), null);
  const ledger = saved ? normalizeMemberFeeLedger(saved) : defaultMemberFeeLedger();
  return { balanceXrp: ledger.balanceXrp, feePct: ledger.feePct };
}

export async function adminMemberOnboardingSnapshot(member: Member): Promise<AdminMemberOnboarding> {
  const safe = publicMember(member);
  const fallback = defaultMemberAutoConfig();
  if (!safeMemberId(member.id)) {
    return {
      ...safe,
      signer: { provisioned: false, address: null },
      regularKeyVerifiedAt: null,
      autoTrade: { enabled: false, mode: 'shadow' },
      lastScan: { decision: null, at: null, scanCount: 0 },
      fees: { balanceXrp: 0, feePct: 0 },
    };
  }

  const [config, signer, lastScan, fees] = await Promise.all([
    peekMemberAutoConfig(member.id),
    loadMemberPublicKey(member.id),
    peekMemberScan(member.id),
    peekMemberFees(member.id),
  ]);
  const current = config || fallback;
  return {
    ...safe,
    signer: {
      provisioned: !!signer.address,
      address: signer.address,
    },
    regularKeyVerifiedAt: current.regularKeyVerifiedAt,
    autoTrade: {
      enabled: current.enabled,
      mode: current.mode,
    },
    lastScan,
    fees,
  };
}

export async function listAdminMemberOnboarding(): Promise<AdminMemberOnboarding[]> {
  const desk = await loadDesk();
  return Promise.all(desk.members.map((member) => adminMemberOnboardingSnapshot(member)));
}

export async function findDeskMember(memberId: string): Promise<Member | null> {
  if (!safeMemberId(memberId)) return null;
  const desk = await loadDesk();
  return desk.members.find((member) => member.id === memberId) || null;
}

export async function adminProvisionMemberSigner(member: Member) {
  const result = await provisionMemberSigner(member);
  if (!result.ok) return result;
  return {
    ok: true as const,
    address: result.address,
    member: await adminMemberOnboardingSnapshot(member),
    note: 'Signer provisioned. The trader must approve SetRegularKey in their own Xaman. Admin cannot sign.',
  };
}

export async function adminCreateMemberRegularKeyPayload(member: Member) {
  const result = await createMemberRegularKeyPayload(member, 'set');
  if (!result.ok) return result;
  return {
    ok: true as const,
    action: 'set' as const,
    url: result.url,
    qr: result.qr,
    uuid: result.uuid,
    regularKey: result.regularKey,
    member: await adminMemberOnboardingSnapshot(member),
    note: 'Send this Xaman link or QR to the trader. Only they can approve SetRegularKey. Admin cannot sign.',
  };
}

export async function adminVerifyMemberRegularKey(member: Member) {
  const result = await verifyMemberRegularKey(member);
  const snapshot = await adminMemberOnboardingSnapshot(member);
  if (!result.ok) {
    return {
      ...result,
      member: snapshot,
    };
  }
  return {
    ok: true as const,
    verified: true,
    regularKey: result.regularKey,
    verifiedAt: result.verifiedAt,
    member: snapshot,
  };
}

export async function adminSetMemberShadowEnabled(member: Member, body: Record<string, unknown>) {
  if (body.mode === 'live') {
    return {
      ok: false as const,
      status: 403,
      error: 'Admin cannot switch a member to live mode. The trader must do that on /auto.',
      code: 'LIVE_MODE_TRADER_ONLY',
      member: await adminMemberOnboardingSnapshot(member),
    };
  }
  if (typeof body.mode === 'string' && body.mode !== 'shadow') {
    return {
      ok: false as const,
      status: 400,
      error: 'Admin can only keep member auto-trade in shadow mode.',
      code: 'MODE_INVALID',
      member: await adminMemberOnboardingSnapshot(member),
    };
  }
  if (typeof body.enabled !== 'boolean') {
    return {
      ok: false as const,
      status: 400,
      error: 'enabled must be true or false.',
      code: 'ENABLED_REQUIRED',
      member: await adminMemberOnboardingSnapshot(member),
    };
  }

  const current = (await peekMemberAutoConfig(member.id)) || defaultMemberAutoConfig();
  if (body.enabled) {
    if (current.mode === 'live') {
      return {
        ok: false as const,
        status: 403,
        error: 'This member is in live mode. Only the trader can turn live auto-trade back on from /auto.',
        code: 'LIVE_MODE_TRADER_ONLY',
        member: await adminMemberOnboardingSnapshot(member),
      };
    }
    const verified = await verifyMemberRegularKey(member);
    if (!verified.ok) {
      return {
        ok: false as const,
        status: verified.status,
        error: verified.error,
        code: verified.code,
        member: await adminMemberOnboardingSnapshot(member),
      };
    }
    const saved = await saveMemberAutoConfig(member.id, {
      ...current,
      regularKey: verified.regularKey,
      regularKeyVerifiedAt: verified.verifiedAt,
      enabled: true,
      mode: 'shadow',
    });
    return {
      ok: true as const,
      enabled: saved.enabled,
      mode: saved.mode,
      member: await adminMemberOnboardingSnapshot(member),
    };
  }

  const saved = await saveMemberAutoConfig(member.id, {
    ...current,
    enabled: false,
  });
  return {
    ok: true as const,
    enabled: saved.enabled,
    mode: saved.mode,
    member: await adminMemberOnboardingSnapshot(member),
  };
}
