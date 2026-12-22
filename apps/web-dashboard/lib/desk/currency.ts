export function decodeCurrency(code: string): string {
  const c = String(code || '');
  if (!c) return c;
  if (c.length === 40) {
    try {
      const name = Buffer.from(c, 'hex').toString('utf8').replace(/\0/g, '').trim();
      return name || c;
    } catch {
      return c;
    }
  }
  return c;
}

export function tokenName(currency: string, fallback?: string): string {
  const decoded = decodeCurrency(currency);
  return (fallback || decoded || currency).trim();
}
