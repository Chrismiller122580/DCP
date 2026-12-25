/** Beta stays free unless MEMBER_FEE_PCT or a stored override is set. */
export const DEFAULT_MEMBER_FEE_PCT = 0;
export const MAX_MEMBER_FEE_PCT = 5;

export function clampMemberFeePct(value: unknown, fallback = DEFAULT_MEMBER_FEE_PCT): number {
  const n = Number(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(MAX_MEMBER_FEE_PCT, Math.max(0, n));
}

/** Parse MEMBER_FEE_PCT. Unset or invalid values stay at the 0% beta default. */
export function configuredMemberFeePct(raw: unknown = process.env.MEMBER_FEE_PCT): number {
  if (raw == null || String(raw).trim() === '') return DEFAULT_MEMBER_FEE_PCT;
  const n = Number(raw);
  if (!Number.isFinite(n)) return DEFAULT_MEMBER_FEE_PCT;
  return clampMemberFeePct(n, DEFAULT_MEMBER_FEE_PCT);
}

/**
 * Use a stored per-member/admin override when it is a finite number.
 * Missing overrides fall back to MEMBER_FEE_PCT / 0%.
 */
export function resolveMemberFeePct(stored?: unknown): number {
  if (stored == null || stored === '') return configuredMemberFeePct();
  const n = Number(stored);
  if (!Number.isFinite(n)) return configuredMemberFeePct();
  return clampMemberFeePct(n, configuredMemberFeePct());
}
