const LOGIN_PATH = '/admin/login';

function requestUrl(input: RequestInfo | URL): string {
  if (typeof input === 'string') return input;
  if (input instanceof URL) return input.toString();
  return input.url;
}

export function clearLegacyAdminToken(): void {
  if (typeof window === 'undefined') return;
  try {
    localStorage.removeItem('adminToken');
  } catch {}
}

export function adminAuthHeaders(extra?: Record<string, string>): Record<string, string> {
  return { ...(extra || {}) };
}

export async function adminFetch(input: RequestInfo | URL, init: RequestInit = {}): Promise<Response> {
  const headers = new Headers(init.headers);
  const auth = headers.get('authorization') || '';
  if (auth.toLowerCase().startsWith('bearer ')) headers.delete('authorization');

  const res = await fetch(input, {
    ...init,
    headers,
    credentials: init.credentials ?? 'same-origin',
  });

  if (res.status === 401 && typeof window !== 'undefined') {
    const path = window.location.pathname;
    const url = requestUrl(input);
    if (path.startsWith('/admin') && path !== LOGIN_PATH && !url.includes('/api/admin/auth/login')) {
      window.location.replace(LOGIN_PATH);
    }
  }

  return res;
}

export async function adminLogout(): Promise<void> {
  clearLegacyAdminToken();
  try {
    await fetch('/api/v1/admin/logout', { method: 'POST', credentials: 'same-origin' });
  } catch {}
}
