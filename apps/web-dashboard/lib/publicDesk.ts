import { getTrading, setTrading } from '@/lib/tradingStore';
import { TRADING_WALLET } from '@/lib/signer/rules';
import { randomCode } from '@/lib/ids';

export type Member = {
  id: string;
  name: string;
  email: string;
  wallet: string;
  code: string;
  referredBy: string | null;
  token: string;
  createdAt: string;
};

export type ServiceConfig = {
  feePct: number;
  feeWallet: string;
  adminCode: string;
  xamanKey: string;
  xamanSecret: string;
  members: Member[];
};

const KEY = 'public-desk';

function code(len = 6) {
  return randomCode(len);
}

export function validWallet(value: string) {
  return /^r[1-9A-HJ-NP-Za-km-z]{24,34}$/.test(value);
}

export async function loadDesk(): Promise<ServiceConfig> {
  const saved = await getTrading(KEY, null);
  if (!saved) {
    const created: ServiceConfig = {
      feePct: 1,
      feeWallet: TRADING_WALLET,
      adminCode: code(),
      xamanKey: '',
      xamanSecret: '',
      members: [],
    };
    await setTrading(KEY, created);
    return created;
  }
  return {
    feePct: Math.min(10, Math.max(0.1, Number(saved.feePct) || 1)),
    feeWallet: validWallet(String(saved.feeWallet || '')) ? String(saved.feeWallet) : TRADING_WALLET,
    adminCode: String(saved.adminCode || code()),
    xamanKey: String(saved.xamanKey || ''),
    xamanSecret: String(saved.xamanSecret || ''),
    members: Array.isArray(saved.members) ? saved.members : [],
  };
}

export async function saveDesk(next: ServiceConfig) {
  await setTrading(KEY, next);
  return next;
}

export function publicService(desk: ServiceConfig) {
  return {
    feePct: desk.feePct,
    feeWallet: desk.feeWallet,
    adminCode: desk.adminCode,
    xamanReady: !!(desk.xamanKey && desk.xamanSecret),
    joinUrl: `/join/${desk.adminCode}`,
  };
}

export function publicMember(member: Member) {
  const { token: _token, ...safe } = member;
  return safe;
}
