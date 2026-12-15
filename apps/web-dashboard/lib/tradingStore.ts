import { prisma } from './prisma';

export async function getTrading(key: string, fallback: any) {
  try {
    const row = await prisma.tradingState.findUnique({ where: { key } });
    return row?.value ?? fallback;
  } catch {
    return fallback;
  }
}

export async function setTrading(key: string, value: any) {
  try {
    await prisma.tradingState.upsert({
      where: { key },
      create: { key, value },
      update: { value },
    });
    return true;
  } catch {
    return false;
  }
}
