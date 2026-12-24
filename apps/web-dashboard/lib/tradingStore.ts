import { prisma } from '@/lib/prisma';

const memory = new Map<string, any>();

export function resetTradingMemoryForTests() {
  memory.clear();
}

export async function getTrading(key: string, fallback: any) {
  try {
    const row = await prisma.tradingState.findUnique({ where: { key } });
    if (row) return row.value;
  } catch {
    if (memory.has(key)) return memory.get(key);
  }
  return fallback;
}

export async function setTrading(key: string, value: any) {
  memory.set(key, value);
  try {
    await prisma.tradingState.upsert({
      where: { key },
      create: { key, value },
      update: { value },
    });
  } catch {
    // Neon unavailable: keep memory copy for this instance
  }
  return true;
}
