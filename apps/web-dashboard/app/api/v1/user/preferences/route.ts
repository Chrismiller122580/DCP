import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { getTrading, setTrading } from '@/lib/tradingStore';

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
  return {
    ...prefs,
    minPoolXrp: Number.isFinite(minPoolXrp) ? minPoolXrp : 10000,
    maxHoldings: Number.isFinite(maxHoldings) ? maxHoldings : 3,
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
    let changed = false;
    if (body.minPoolXrp != null && Number.isFinite(Number(body.minPoolXrp))) {
      next.minPoolXrp = Math.max(0, Number(body.minPoolXrp));
      changed = true;
    }
    if (body.maxHoldings != null && Number.isFinite(Number(body.maxHoldings))) {
      next.maxHoldings = Math.max(1, Math.min(12, Math.round(Number(body.maxHoldings))));
      changed = true;
    }
    if (changed) await setTrading('buy-limits', next);
    return NextResponse.json(await withLimits({ email: user.email, ...prefs }));
  } catch (e: any) {
    return NextResponse.json({ error: e.message || 'prefs failed' }, { status: 500 });
  }
}
