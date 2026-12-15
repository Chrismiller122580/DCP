import { NextResponse } from 'next/server';
import { getTrading, setTrading } from '@/lib/tradingStore';

const DEFAULT_PREFS = {
  email: 'Cortlandblackstone@gmail.com',
  notificationsEnabled: false,
  soundEnabled: true,
  riskLevel: 3,
  goalXrp: 20,
  dailyLossLimitXrp: 8,
  intervalMin: 30,
  tradingWallet: 'rNBYkS1ZHSekLLoFHGAvbTtgAaXXi9Fm71',
};

function isAdmin(request: Request) {
  const auth = request.headers.get('authorization');
  const adminKey = request.headers.get('x-admin-key');
  return auth === 'Bearer temp-admin-token' || adminKey === process.env.NEXT_PUBLIC_ADMIN_API_KEY;
}

export async function GET(request: Request) {
  if (!isAdmin(request)) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const prefs = await getTrading('user-prefs', DEFAULT_PREFS);
  return NextResponse.json(prefs);
}

export async function POST(request: Request) {
  if (!isAdmin(request)) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const body = await request.json();
  const current = await getTrading('user-prefs', DEFAULT_PREFS);
  const next = { ...current, ...body };
  await setTrading('user-prefs', next);
  return NextResponse.json(next);
}
