const HEX40 = /^[0-9A-Fa-f]{40}$/;

export type TrustLineLike = {
  currency?: unknown;
  account?: unknown;
  issuer?: unknown;
  balance?: unknown;
  limit?: unknown;
};

export type TrustLineIndex = {
  names: Set<string>;
  keys: Set<string>;
};

function hexToBytes(hex: string): number[] {
  const bytes: number[] = [];
  for (let i = 0; i < hex.length; i += 2) {
    bytes.push(parseInt(hex.slice(i, i + 2), 16));
  }
  return bytes;
}

function bytesToHex(bytes: number[]): string {
  return bytes.map((b) => b.toString(16).padStart(2, '0')).join('').toUpperCase();
}

function decodeHexCurrency(hex: string): string {
  const bytes = hexToBytes(hex);
  while (bytes.length && bytes[bytes.length - 1] === 0) bytes.pop();
  if (!bytes.length) return '';
  try {
    return new TextDecoder('utf-8', { fatal: false }).decode(Uint8Array.from(bytes)).replace(/\0/g, '').trim();
  } catch {
    return '';
  }
}

/** Decode a 3-char XRPL code or a 40-char hex currency. Already-decoded tickers are returned unchanged. */
export function decodeCurrency(code: string): string {
  const c = String(code || '').trim();
  if (!c) return '';
  if (c.length === 3) return c;
  if (HEX40.test(c)) {
    const text = decodeHexCurrency(c);
    return text || c.toUpperCase();
  }
  return c;
}

/** Canonical ledger form: 3-char codes stay 3 chars; longer tickers become 40-char hex. */
export function canonicalCurrency(code: string): string {
  const c = String(code || '').trim();
  if (!c) return '';
  if (HEX40.test(c)) return c.toUpperCase();
  if (c.length === 3) return c.toUpperCase();
  const decoded = decodeCurrency(c);
  const name = decoded || c;
  if (name.length === 3) return name.toUpperCase();
  const bytes = Array.from(name).map((ch) => ch.charCodeAt(0) & 0xff);
  while (bytes.length < 20) bytes.push(0);
  return bytesToHex(bytes.slice(0, 20));
}

/** All comparable keys for a ticker, hex code, or mixed-case name. */
export function currencyKeys(code: string): string[] {
  const raw = String(code || '').trim();
  if (!raw) return [];
  const decoded = decodeCurrency(raw);
  const canonical = canonicalCurrency(raw);
  return [...new Set([raw.toUpperCase(), decoded.toUpperCase(), canonical].filter(Boolean))];
}

export function currenciesMatch(left: string, right: string): boolean {
  const a = currencyKeys(left);
  const b = new Set(currencyKeys(right));
  return a.some((key) => b.has(key));
}

function issuerOf(line: TrustLineLike): string {
  return String(line.account || line.issuer || '').trim();
}

/** Index every open trust line, including zero-balance lines. */
export function indexTrustLines(lines: TrustLineLike[] | null | undefined): TrustLineIndex {
  const names = new Set<string>();
  const keys = new Set<string>();
  for (const line of Array.isArray(lines) ? lines : []) {
    const currency = String(line?.currency || '').trim();
    if (!currency) continue;
    const issuer = issuerOf(line);
    for (const key of currencyKeys(currency)) {
      names.add(key);
      if (issuer) keys.add(`${key}|${issuer}`);
    }
  }
  return { names, keys };
}

/**
 * True when the wallet already has this trust line.
 * Matches 3-char codes and 40-char hex, any balance, and issuer when one is given.
 */
export function hasTrustLine(index: TrustLineIndex, tokenOrCurrency: string, issuer?: string | null): boolean {
  const keys = currencyKeys(tokenOrCurrency);
  if (!keys.length) return false;
  const wantedIssuer = String(issuer || '').trim();
  if (wantedIssuer) {
    return keys.some((key) => index.keys.has(`${key}|${wantedIssuer}`));
  }
  return keys.some((key) => index.names.has(key));
}

export function trustKeySet(lines: TrustLineLike[] | null | undefined): Set<string> {
  return indexTrustLines(lines).keys;
}
