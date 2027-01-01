export const REGULAR_KEY_QR_STORAGE_KEY = 'dcp-regularkey-qr';
export const REGULAR_KEY_POLL_INTERVAL_MS = 4000;
export const XRPL_SERVICES_TOOLS_URL = 'https://xrpl.services/tools';

export type RegularKeyQrPayload = {
  uuid: string;
  url: string;
  qr: string | null;
  regularKey: string;
  createdAt: string;
};

export function needsRegularKeyOnboarding(config: { regularKeyVerifiedAt?: string | null } | null | undefined): boolean {
  return !config?.regularKeyVerifiedAt;
}

export function regularKeyOnboardingFallbackNote(): string {
  return 'If Xaman cannot scan this QR, open Xaman, scan the code from another device, or set this RegularKey manually. Never paste a seed or private key.';
}

type StorageLike = {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
};

function isRegularKeyQrPayload(value: unknown): value is RegularKeyQrPayload {
  if (!value || typeof value !== 'object') return false;
  const row = value as Record<string, unknown>;
  return typeof row.uuid === 'string' && !!row.uuid
    && typeof row.url === 'string' && !!row.url
    && (row.qr == null || typeof row.qr === 'string')
    && typeof row.regularKey === 'string' && !!row.regularKey
    && typeof row.createdAt === 'string' && !!row.createdAt;
}

export function persistRegularKeyQr(storage: StorageLike | null | undefined, payload: RegularKeyQrPayload): void {
  if (!storage) return;
  try {
    storage.setItem(REGULAR_KEY_QR_STORAGE_KEY, JSON.stringify(payload));
  } catch {
    // Ignore quota or private-mode storage failures; the in-memory QR still works.
  }
}

export function loadPersistedRegularKeyQr(storage: StorageLike | null | undefined): RegularKeyQrPayload | null {
  if (!storage) return null;
  try {
    const raw = storage.getItem(REGULAR_KEY_QR_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return isRegularKeyQrPayload(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

export function clearPersistedRegularKeyQr(storage: StorageLike | null | undefined): void {
  if (!storage) return;
  try {
    storage.removeItem(REGULAR_KEY_QR_STORAGE_KEY);
  } catch {
    // Ignore storage failures.
  }
}

export function regularKeyUuidFromSearch(search: string): string | null {
  try {
    const params = new URLSearchParams(search.startsWith('?') ? search.slice(1) : search);
    const uuid = (params.get('regularkey') || '').trim();
    return uuid || null;
  } catch {
    return null;
  }
}
