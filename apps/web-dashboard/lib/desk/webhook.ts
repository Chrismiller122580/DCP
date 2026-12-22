import type { DeskEvent, DeskMode } from './types';
import { webhookAllowed } from './mode';

export async function dispatchDeskEvents(mode: DeskMode, events: DeskEvent[]): Promise<{ sent: number; skipped: string | null }> {
  if (!events.length) return { sent: 0, skipped: 'no events' };
  if (!webhookAllowed(mode)) return { sent: 0, skipped: mode === 'shadow' ? 'shadow mode' : 'DESK_WEBHOOK_URL unset' };
  const url = process.env.DESK_WEBHOOK_URL;
  if (!url) return { sent: 0, skipped: 'DESK_WEBHOOK_URL unset' };
  const headers: Record<string, string> = { 'content-type': 'application/json' };
  if (process.env.DESK_WEBHOOK_SECRET) headers['x-desk-webhook-secret'] = process.env.DESK_WEBHOOK_SECRET;
  let sent = 0;
  for (const event of events) {
    try {
      const res = await fetch(url, {
        method: 'POST',
        headers,
        body: JSON.stringify({ source: 'dcp-desk', mode, event }),
        signal: AbortSignal.timeout(8000),
      });
      if (res.ok) sent += 1;
    } catch {
      // webhook failures must not fail the cron
    }
  }
  return { sent, skipped: null };
}
