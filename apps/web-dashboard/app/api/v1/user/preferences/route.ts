import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { getTrading, setTrading } from '@/lib/tradingStore';
import { alignedCooldownHours, alignedMaxHoldings } from '@/lib/desk/rules';

const DEFAULT_EMAIL = 'Cortlandblackstone@gmail.com';

const DEFAULT_PREFS = {
  notificationsEnabled: false,
  soundEnabled: true,
  riskLevel: 3,
  goalXrp: 20,
  dailyLossLimitXrp: 8,
  intervalMin: 30,
  tradingWallet: 'rNBYkS1ZHSekLLoFHGAvbTtgAaXXi9Fm71',
  goalLocked: false,
  sweepPct: 50,
  floorXrp: 1000,
  sweepLocked: false,
  floorLocked: false,
  riskLocked: false,
};

function isAdmin(request: Request) {
  const auth = request.headers.get('authorization');
  const adminKey = request.headers.get('x-admin-key');
  return auth === 'Bearer temp-admin-token' || adminKey === process.env.NEXT_PUBLIC_ADMIN_API_KEY;
}

async function getOrCreateUser(email: string) {
  let user = await prisma.user.findUnique({ where: { email }, include: { preferences: true } });
  if (!user) {
    user = await prisma.user.create({
      data: {
        email,
        passwordHash: 'temp',
        preferences: { create: DEFAULT_PREFS },
      },
      include: { preferences: true },
    });
  } else if (!user.preferences) {
    await prisma.userPreference.create({ data: { userId: user.id, ...DEFAULT_PREFS } });
    user = await prisma.user.findUnique({ where: { email }, include: { preferences: true } });
  }
  return user!;
}

async function withLimits(prefs: any) {
  const limits = await getTrading('buy-limits', {});
  const minPoolXrp = Number(limits?.minPoolXrp);
  const maxHoldings = Number(limits?.maxHoldings);
  const min24hMove = Number(limits?.min24hMove);
  const minVolumePace = Number(limits?.minVolumePace);
  const maxDrawdownPct = Number(limits?.maxDrawdownPct);
  const maxSpreadPct = Number(limits?.maxSpreadPct);
  const cooldownHours = alignedCooldownHours(limits?.cooldownHours);
  return {
    ...prefs,
    minPoolXrp: Number.isFinite(minPoolXrp) ? minPoolXrp : 10000,
    maxHoldings: alignedMaxHoldings(Number.isFinite(maxHoldings) ? maxHoldings : undefined),
    min24hMove: Number.isFinite(min24hMove) ? min24hMove : prefs.min24hMove,
    minVolumePace: Number.isFinite(minVolumePace) ? minVolumePace : prefs.minVolumePace,
    maxDrawdownPct: Number.isFinite(maxDrawdownPct) ? maxDrawdownPct : prefs.maxDrawdownPct,
    maxSpreadPct: Number.isFinite(maxSpreadPct) ? maxSpreadPct : prefs.maxSpreadPct,
    cooldownHours,
    cooldownAfterStopHours: 0,
    maxOpenPositions: 4,
    maxOpenPositionsFifthSlot: 5,
    fifthSlotSpendableXrp: 600,
    maxPositionXrp: 400,
  };
}

export async function GET(request: Request) {
  if (!isAdmin(request)) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  try {
    const user = await getOrCreateUser(DEFAULT_EMAIL);
    return NextResponse.json(await withLimits({ email: user.email, ...user.preferences }));
  } catch (e: any) {
    return NextResponse.json({ error: e.message || 'prefs failed' }, { status: 500 });
  }
}

export async function POST(request: Request) {
  if (!isAdmin(request)) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  try {
    const body = await request.json();
    const user = await getOrCreateUser(DEFAULT_EMAIL);
    const prefs = await prisma.userPreference.update({
      where: { userId: user.id },
      data: {
        notificationsEnabled: body.notificationsEnabled ?? undefined,
        soundEnabled: body.soundEnabled ?? undefined,
        riskLevel: body.riskLevel ?? undefined,
        goalXrp: body.goalXrp ?? undefined,
        dailyLossLimitXrp: body.dailyLossLimitXrp ?? undefined,
        intervalMin: body.intervalMin ?? undefined,
        tradingWallet: body.tradingWallet ?? undefined,
        goalLocked: body.goalLocked ?? undefined,
        sweepPct: body.sweepPct ?? undefined,
        floorXrp: body.floorXrp ?? undefined,
        sweepLocked: body.sweepLocked ?? undefined,
        floorLocked: body.floorLocked ?? undefined,
        riskLocked: body.riskLocked ?? undefined,
      },
    });
    const prev = await getTrading('buy-limits', {});
    const next = { ...prev, at: new Date().toISOString() };
    const take = (key: string, min: number, max: number) => {
      if (body[key] == null || !Number.isFinite(Number(body[key]))) return;
      next[key] = Math.max(min, Math.min(max, Number(body[key])));
    };
    take('minPoolXrp', 0, 100000000);
    take('maxHoldings', 1, 12);
    take('min24hMove', -50, 100);
    take('minVolumePace', 0, 20);
    take('maxDrawdownPct', 0, 50);
    take('maxSpreadPct', 0.1, 20);
    if ([0, 3, 6, 12, 24].includes(Number(body.cooldownHours))) next.cooldownHours = Number(body.cooldownHours);
    if (next.maxHoldings != null) next.maxHoldings = Math.round(Number(next.maxHoldings));
    await setTrading('buy-limits', next);
    return NextResponse.json(await withLimits({ email: user.email, ...prefs }));
  } catch (e: any) {
    return NextResponse.json({ error: e.message || 'prefs failed' }, { status: 500 });
  }
}
