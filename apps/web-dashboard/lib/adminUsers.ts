const SECRET_USER_KEYS = new Set([
  'passwordHash',
  'password',
  'hash',
  'secret',
  'seed',
  'privateKey',
]);

export const ADMIN_USER_PUBLIC_SELECT = {
  id: true,
  email: true,
  role: true,
  createdAt: true,
  updatedAt: true,
  preferences: true,
} as const;

export type PublicAdminUser = {
  id: string;
  email: string;
  role: string;
  createdAt: Date | string;
  updatedAt: Date | string;
  preferences: unknown;
};

function isSecretKey(key: string): boolean {
  if (SECRET_USER_KEYS.has(key)) return true;
  const lower = key.toLowerCase();
  return lower.includes('password') || lower.endsWith('hash') || lower.includes('secret');
}

/** Drop password hashes and other secret fields from an admin user payload. */
export function publicAdminUser(user: Record<string, unknown> | null | undefined): PublicAdminUser | null {
  if (!user || typeof user !== 'object') return null;
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(user)) {
    if (isSecretKey(key)) continue;
    out[key] = value;
  }
  return {
    id: String(out.id || ''),
    email: String(out.email || ''),
    role: String(out.role || 'admin'),
    createdAt: (out.createdAt as Date | string) || '',
    updatedAt: (out.updatedAt as Date | string) || '',
    preferences: out.preferences ?? null,
  };
}

export function publicAdminUsers(users: unknown): PublicAdminUser[] {
  if (!Array.isArray(users)) return [];
  return users
    .map((row) => publicAdminUser(row as Record<string, unknown>))
    .filter((row): row is PublicAdminUser => !!row);
}

export function payloadHasPasswordHash(value: unknown): boolean {
  if (!value || typeof value !== 'object') return false;
  if (Array.isArray(value)) return value.some(payloadHasPasswordHash);
  for (const [key, child] of Object.entries(value as Record<string, unknown>)) {
    if (key === 'passwordHash' || isSecretKey(key)) return true;
    if (payloadHasPasswordHash(child)) return true;
  }
  return false;
}
