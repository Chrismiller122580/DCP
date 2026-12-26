const JOIN_CODE_RE = /^[A-Z0-9]{4,12}$/;

export function normalizeJoinCode(raw: string | null | undefined): string {
  const code = String(raw || '')
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '')
    .slice(0, 12);
  return JOIN_CODE_RE.test(code) ? code : '';
}

export function joinPathForCode(code: string | null | undefined): string {
  const normalized = normalizeJoinCode(code);
  return normalized ? '/join/' + encodeURIComponent(normalized) : '/join';
}

export function referralFromJoinLocation(opts: {
  pathname?: string | null;
  search?: string | null;
  codeParam?: string | null;
}): string {
  const fromParam = normalizeJoinCode(opts.codeParam);
  if (fromParam) return fromParam;

  const pathname = String(opts.pathname || '');
  const pathMatch = pathname.match(/^\/join\/([^/?#]+)/i);
  const fromPath = normalizeJoinCode(pathMatch ? decodeURIComponent(pathMatch[1]) : '');
  if (fromPath) return fromPath;

  const search = String(opts.search || '');
  const params = new URLSearchParams(search.startsWith('?') ? search.slice(1) : search);
  return normalizeJoinCode(params.get('ref') || params.get('code') || '');
}

export function joinPathPreservingReferral(opts: {
  pathname?: string | null;
  search?: string | null;
  codeParam?: string | null;
}): string {
  return joinPathForCode(referralFromJoinLocation(opts));
}
