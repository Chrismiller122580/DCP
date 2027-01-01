const SAFE_HOST = /^(?:localhost|127\.0\.0\.1|\[::1\]|(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)*[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)(?::\d{1,5})?$/i;

function firstHeaderValue(value: string | null): string {
  return (value || '').split(',')[0].trim();
}

function isLocalHost(host: string): boolean {
  return /^(?:localhost|127\.0\.0\.1|\[::1\])(?::\d{1,5})?$/i.test(host);
}

function originFromParts(proto: string, host: string): string | null {
  if (proto !== 'http' && proto !== 'https') return null;
  if (!SAFE_HOST.test(host)) return null;
  return `${proto}://${host}`;
}

export function publicRequestOrigin(request: Request): string | null {
  let parsed: URL;
  try {
    parsed = new URL(request.url);
  } catch {
    return null;
  }

  const configured = process.env.NEXT_PUBLIC_APP_URL?.trim();
  if (configured) {
    try {
      const app = new URL(configured);
      const origin = originFromParts(app.protocol.replace(':', ''), app.host);
      if (origin) return origin;
    } catch {
      // Fall through to the request origin when the configured URL is unusable.
    }
  }

  const proto = (firstHeaderValue(request.headers.get('x-forwarded-proto')) || parsed.protocol.replace(':', '')).toLowerCase();
  const forwardedHost = firstHeaderValue(request.headers.get('x-forwarded-host'));
  const hostHeader = firstHeaderValue(request.headers.get('host'));
  const headerHost = forwardedHost || hostHeader || parsed.host;

  if (parsed.host && SAFE_HOST.test(parsed.host) && !isLocalHost(parsed.host) && parsed.host !== headerHost) {
    return originFromParts(parsed.protocol.replace(':', ''), parsed.host);
  }

  return originFromParts(proto, headerHost) || originFromParts(parsed.protocol.replace(':', ''), parsed.host);
}

export function xamanSigninReturnUrl(origin: string): { app: string; web: string } | null {
  try {
    const parsed = new URL(origin);
    if (parsed.username || parsed.password) return null;
    const safeOrigin = originFromParts(parsed.protocol.replace(':', ''), parsed.host);
    if (!safeOrigin) return null;
    // Xaman replaces the literal `{id}` token with the payload UUID. Do not encode the braces.
    const url = `${safeOrigin}/login?signin={id}`;
    return { app: url, web: url };
  } catch {
    return null;
  }
}

export function xamanAutoReturnUrl(origin: string): { app: string; web: string } | null {
  try {
    const parsed = new URL(origin);
    if (parsed.username || parsed.password) return null;
    const safeOrigin = originFromParts(parsed.protocol.replace(':', ''), parsed.host);
    if (!safeOrigin) return null;
    // Xaman replaces the literal `{id}` token with the payload UUID. Do not encode the braces.
    const url = `${safeOrigin}/auto?regularkey={id}`;
    return { app: url, web: url };
  } catch {
    return null;
  }
}
