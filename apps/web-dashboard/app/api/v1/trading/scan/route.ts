import { NextResponse } from 'next/server';
import { getTrading, setTrading } from '@/lib/tradingStore';

function isAdmin(request: Request) {
  const auth = request.headers.get('authorization');
  return auth === 'Bearer temp-admin-token';
}

export async function GET(request: Request) {
  if (!isAdmin(request)) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const prefs = await getTrading('preferences', {});
  const intervalMin = Number(prefs.intervalMin ?? 30);
  const state = await getTrading('scan-state', { lastScanAt: null });
  const last = state.lastScanAt ? new Date(state.lastScanAt).getTime() : 0;
  const nextAt = last + intervalMin * 60 * 1000;
  const due = Date.now() >= nextAt;
  return NextResponse.json({
    intervalMin,
    lastScanAt: state.lastScanAt,
    nextScanAt: last ? new Date(nextAt).toISOString() : null,
    due,
    msUntilNext: Math.max(0, nextAt - Date.now()),
  });
}

export async function POST(request: Request) {
  if (!isAdmin(request)) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const prefs = await getTrading('preferences', {});
  const intervalMin = Number(prefs.intervalMin ?? 30);
  const state = await getTrading('scan-state', { lastScanAt: null });
  const last = state.lastScanAt ? new Date(state.lastScanAt).getTime() : 0;
  const nextAt = last + intervalMin * 60 * 1000;
  if (Date.now() < nextAt && last) {
    return NextResponse.json({ ok: false, code: 'TOO_SOON', intervalMin, nextScanAt: new Date(nextAt).toISOString() }, { status: 429 });
  }
  const now = new Date().toISOString();
  await setTrading('scan-state', { lastScanAt: now, intervalMin });
  return NextResponse.json({ ok: true, scannedAt: now, intervalMin });
}
