import { getTrading } from '@/lib/tradingStore';
import type { DeskMode } from './types';

export async function resolveDeskMode(): Promise<DeskMode> {
  const env = String(process.env.DESK_MODE || '').trim().toLowerCase();
  if (env === 'live' || env === 'shadow') return env;
  const stored = await getTrading('desk-mode', null);
  const flag = String(stored?.mode || stored || '').trim().toLowerCase();
  if (flag === 'live') return 'live';
  return 'shadow';
}

export function webhookAllowed(mode: DeskMode): boolean {
  if (!process.env.DESK_WEBHOOK_URL) return false;
  if (mode === 'live') return true;
  return String(process.env.DESK_WEBHOOK_SHADOW || '').toLowerCase() === 'true';
}
