import { getTrading, setTrading } from '@/lib/tradingStore';

export type TradeSwitches = { bot: boolean; app: boolean };

export async function loadSwitches(): Promise<TradeSwitches> {
  const saved = await getTrading('trade-switches', null);
  if (!saved) {
    const created = { bot: true, app: false };
    await setTrading('trade-switches', created);
    return created;
  }
  return { bot: saved.bot !== false, app: saved.app === true };
}

export async function saveSwitches(next: Partial<TradeSwitches>): Promise<TradeSwitches> {
  const current = await loadSwitches();
  const saved = {
    bot: typeof next.bot === 'boolean' ? next.bot : current.bot,
    app: typeof next.app === 'boolean' ? next.app : current.app,
  };
  await setTrading('trade-switches', saved);
  return saved;
}
