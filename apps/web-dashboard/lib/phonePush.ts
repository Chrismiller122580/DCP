import { adminSessionToken } from '@/lib/adminSession';
export function pushKeyBytes(key: string) {
  const pad = '='.repeat((4 - (key.length % 4)) % 4);
  const b64 = (key + pad).replace(/-/g, '+').replace(/_/g, '/');
  const raw = atob(b64);
  const out = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
  return out;
}

export async function subscribePhone(): Promise<{ ok: true; endpoint: string } | { ok: false; reason: string }> {
  if (typeof window === 'undefined' || !('serviceWorker' in navigator) || !('PushManager' in window)) {
    return { ok: false, reason: 'This phone browser cannot take push alerts.' };
  }
  const perm = await Notification.requestPermission();
  if (perm !== 'granted') return { ok: false, reason: 'Notification permission was not granted.' };
  const reg = await navigator.serviceWorker.register('/sw.js');
  const keyRes = await fetch('/api/v1/notifications/subscribe');
  const keyBody = await keyRes.json().catch(() => ({}));
  if (!keyBody.publicKey) return { ok: false, reason: 'Phone push is not configured on the server yet.' };
  const sub = await reg.pushManager.subscribe({
    userVisibleOnly: true,
    applicationServerKey: pushKeyBytes(keyBody.publicKey),
  });
  const token = adminSessionToken();
  const saved = await fetch('/api/v1/notifications/subscribe', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', authorization: 'Bearer ' + token },
    body: JSON.stringify(sub),
  });
  if (!saved.ok) return { ok: false, reason: 'The phone could not be registered.' };
  const json = sub.toJSON();
  return { ok: true, endpoint: json.endpoint || '' };
}
