import { clearPendingXamanSignin } from '@/lib/xamanSigninPersist';

export const MEMBER_LOCAL_KEY = 'dcp-member';

export type LocalMember = {
  id?: string;
  name?: string;
  email?: string;
  wallet?: string;
  code?: string;
  referredBy?: string | null;
  token?: string;
};

type StorageLike = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

export function readLocalMember(storage: Pick<Storage, 'getItem'> | null | undefined): LocalMember | null {
  if (!storage) return null;
  try {
    const raw = storage.getItem(MEMBER_LOCAL_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as LocalMember;
    if (!parsed || typeof parsed !== 'object') return null;
    if (!parsed.wallet && !parsed.email) return null;
    return parsed;
  } catch {
    return null;
  }
}

export function writeLocalMember(
  storage: Pick<Storage, 'setItem'> | null | undefined,
  member: LocalMember,
): void {
  if (!storage || !member) return;
  try {
    storage.setItem(MEMBER_LOCAL_KEY, JSON.stringify(member));
  } catch {
    // Ignore storage failures; the HttpOnly session cookie is the source of truth.
  }
}

export function clearLocalMember(storage: Pick<Storage, 'removeItem'> | null | undefined): void {
  if (!storage) return;
  try {
    storage.removeItem(MEMBER_LOCAL_KEY);
  } catch {
    // Ignore storage failures while signing out.
  }
}

export function resolveTradeMember(opts: {
  sessionMember?: LocalMember | null;
  localMember?: LocalMember | null;
}): { member: LocalMember | null; source: 'session' | 'local' | null } {
  if (opts.sessionMember?.wallet || opts.sessionMember?.email) {
    return { member: opts.sessionMember, source: 'session' };
  }
  if (opts.localMember?.wallet || opts.localMember?.email) {
    return { member: opts.localMember, source: 'local' };
  }
  return { member: null, source: null };
}

export function memberRequestInit(member?: LocalMember | null): RequestInit {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (member?.token) headers.authorization = 'Bearer ' + member.token;
  return { credentials: 'include', headers };
}

export async function signOutMemberSession(opts: {
  logout?: () => Promise<unknown>;
  localStorage?: StorageLike | null;
  sessionStorage?: Pick<Storage, 'removeItem'> | null;
}): Promise<void> {
  try {
    if (opts.logout) await opts.logout();
  } catch {
    // Still clear local state if the logout request fails.
  }
  clearLocalMember(opts.localStorage);
  clearPendingXamanSignin(opts.sessionStorage);
}

export async function fetchMemberSession(): Promise<LocalMember | null> {
  const res = await fetch('/api/v1/public/auth/session', { credentials: 'include' });
  if (!res.ok) return null;
  const data = await res.json().catch(() => ({}));
  return data?.member && typeof data.member === 'object' ? data.member as LocalMember : null;
}

export async function logoutMemberSession(): Promise<void> {
  await fetch('/api/v1/public/auth/logout', { method: 'POST', credentials: 'include' });
}
