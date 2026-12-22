import type { DeskMode } from './types';

/** Live only when DESK_MODE is exactly live. Unset or unrecognized values stay shadow. */
export function deskModeFromEnv(raw: string | undefined | null = process.env.DESK_MODE): DeskMode {
  return String(raw || '').trim().toLowerCase() === 'live' ? 'live' : 'shadow';
}

export async function resolveDeskMode(): Promise<DeskMode> {
  return deskModeFromEnv(process.env.DESK_MODE);
}

export function webhookAllowed(mode: DeskMode): boolean {
  if (!process.env.DESK_WEBHOOK_URL) return false;
  if (mode === 'live') return true;
  return String(process.env.DESK_WEBHOOK_SHADOW || '').toLowerCase() === 'true';
}
