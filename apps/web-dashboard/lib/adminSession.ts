export function adminSessionToken(): string {
  if (typeof window === 'undefined') return '';
  return localStorage.getItem('adminToken') || '';
}

export function adminAuthHeaders(extra?: Record<string, string>): Record<string, string> {
  const token = adminSessionToken();
  return {
    ...(extra || {}),
    ...(token ? { authorization: 'Bearer ' + token } : {}),
  };
}
