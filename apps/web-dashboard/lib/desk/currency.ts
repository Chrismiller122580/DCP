import { decodeCurrency as decodeShared } from '../currency';

export function decodeCurrency(code: string): string {
  return decodeShared(code);
}

export function tokenName(currency: string, fallback?: string): string {
  const decoded = decodeCurrency(currency);
  return (fallback || decoded || currency).trim();
}
