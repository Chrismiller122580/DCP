import { decodeCurrency } from './currency';

const DAY = 24 * 60 * 60 * 1000;

export function freshDismissedNames(rows: unknown, now = Date.now()): Set<string> {
  const out = new Set<string>();
  if (!Array.isArray(rows)) return out;
  for (const row of rows) {
    if (!row || typeof row !== 'object') continue;
    const token = String((row as { token?: string }).token || '').trim().toUpperCase();
    const at = String((row as { at?: string }).at || '');
    if (!token || !at) continue;
    const ts = new Date(at).getTime();
    if (!Number.isFinite(ts) || now - ts > DAY) continue;
    out.add(token);
  }
  return out;
}

export async function loadDismissedTokens(now = Date.now()): Promise<Set<string>> {
  const { getTrading } = await import('@/lib/tradingStore');
  const saved = await getTrading('dismissed-prospects', []);
  return freshDismissedNames(saved, now);
}

export function isDismissedToken(token: string, currency: string, dismissed: Set<string>): boolean {
  if (!dismissed.size) return false;
  const names = [token, currency, decodeCurrency(currency)].map((n) => String(n || '').trim().toUpperCase()).filter(Boolean);
  return names.some((n) => dismissed.has(n));
}

export function dismissedSkipReason(token: string): string {
  return `dismissed: ${token.toUpperCase()} is on the desk dismissed list`;
}
