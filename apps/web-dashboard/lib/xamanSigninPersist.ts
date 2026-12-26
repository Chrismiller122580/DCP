export const PENDING_XAMAN_SIGNIN_KEY = 'dcp-pending-xaman-signin';
export const XAMAN_SIGNIN_QUERY = 'signin';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export type PendingXamanSignin = {
  uuid: string;
  url: string | null;
  qr: string | null;
};

type StorageLike = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

export function isXamanPayloadUuid(value: string | null | undefined): value is string {
  return typeof value === 'string' && UUID_RE.test(value);
}

export function readSigninUuidFromSearch(search: string): string | null {
  const params = new URLSearchParams(search.startsWith('?') ? search.slice(1) : search);
  const uuid = params.get(XAMAN_SIGNIN_QUERY);
  return isXamanPayloadUuid(uuid) ? uuid : null;
}

export function readPendingXamanSignin(storage: Pick<Storage, 'getItem'> | null | undefined): PendingXamanSignin | null {
  if (!storage) return null;
  try {
    const raw = storage.getItem(PENDING_XAMAN_SIGNIN_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { uuid?: unknown; url?: unknown; qr?: unknown };
    if (!isXamanPayloadUuid(typeof parsed?.uuid === 'string' ? parsed.uuid : null)) return null;
    return {
      uuid: parsed.uuid as string,
      url: typeof parsed.url === 'string' && parsed.url ? parsed.url : null,
      qr: typeof parsed.qr === 'string' && parsed.qr ? parsed.qr : null,
    };
  } catch {
    return null;
  }
}

export function resolvePendingXamanSignin(opts: {
  search: string;
  storage?: Pick<Storage, 'getItem'> | null;
}): PendingXamanSignin | null {
  const fromQuery = readSigninUuidFromSearch(opts.search);
  const fromStorage = readPendingXamanSignin(opts.storage);
  if (fromQuery) {
    if (fromStorage?.uuid === fromQuery) return fromStorage;
    return { uuid: fromQuery, url: null, qr: null };
  }
  return fromStorage;
}

export function persistPendingXamanSignin(
  storage: Pick<Storage, 'setItem'> | null | undefined,
  pending: PendingXamanSignin,
): void {
  if (!storage || !isXamanPayloadUuid(pending.uuid)) return;
  try {
    storage.setItem(PENDING_XAMAN_SIGNIN_KEY, JSON.stringify({
      uuid: pending.uuid,
      url: pending.url || null,
      qr: pending.qr || null,
    }));
  } catch {
    // Private mode or blocked storage should not stop SignIn polling.
  }
}

export function clearPendingXamanSignin(storage: Pick<Storage, 'removeItem'> | null | undefined): void {
  if (!storage) return;
  try {
    storage.removeItem(PENDING_XAMAN_SIGNIN_KEY);
  } catch {
    // Ignore storage failures while clearing a finished SignIn.
  }
}

export function loginPathWithSignin(uuid: string): string {
  return `/login?${XAMAN_SIGNIN_QUERY}=${encodeURIComponent(uuid)}`;
}

export function pathWithSignin(pathname: string, search: string, uuid: string): string {
  const params = new URLSearchParams(search.startsWith('?') ? search.slice(1) : search);
  params.set(XAMAN_SIGNIN_QUERY, uuid);
  const next = params.toString();
  return next ? `${pathname}?${next}` : pathname;
}

export function loginPathWithoutSignin(pathname: string, search: string): string {
  const params = new URLSearchParams(search.startsWith('?') ? search.slice(1) : search);
  params.delete(XAMAN_SIGNIN_QUERY);
  const next = params.toString();
  return next ? `${pathname}?${next}` : pathname;
}

/** Mobile browsers can open Xaman twice if SignIn auto-calls window.open. */
export function shouldAutoOpenXamanSignin(): boolean {
  return false;
}

export type { StorageLike };
