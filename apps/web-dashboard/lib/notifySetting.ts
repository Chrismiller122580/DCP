import { adminSessionToken } from '@/lib/adminSession';
export async function notifySetting(key: string, oldValue: any, newValue: any) {
  try {
    const token = adminSessionToken();
    await fetch('/api/v1/trading/prepare', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', authorization: 'Bearer ' + token },
      body: JSON.stringify({
        type: 'setting_changed',
        key,
        old: oldValue ?? null,
        new: newValue ?? null,
        at: new Date().toISOString(),
      }),
    });
  } catch {}
}
