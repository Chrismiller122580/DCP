import { adminFetch } from '@/lib/adminSession';
export async function notifySetting(key: string, oldValue: any, newValue: any) {
  try {
    await adminFetch('/api/v1/trading/prepare', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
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
