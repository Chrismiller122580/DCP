import { NextResponse } from 'next/server';
import { getTrading, setTrading } from '@/lib/tradingStore';
import { isAdmin, requireAdmin } from '@/lib/desk/auth';

export async function POST(request: Request) {
  const auth = requireAdmin(request, '/api/v1/trading/prepare', { audit: true });
  if (!auth.ok) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const body = await request.json().catch(() => ({}));
  const universe = await getTrading('universe', null);
  const names = Array.isArray(universe?.tokens) ? universe.tokens : [];
  const stored = { ...body, tokens: body.tokens || names, receivedAt: new Date().toISOString(), pending: true };
  if (body.type === 'playback' || body.action === 'mode') {
    const prev = await getTrading('desk-live', {});
    await setTrading('desk-live', {
      ...prev,
      mode: body.type === 'playback' ? (body.mode || prev.mode || 'auto') : (body.value || prev.mode || 'auto'),
      rules: body.rules || prev.rules || null,
      riskLevel: body.riskLevel ?? prev.riskLevel,
      at: new Date().toISOString(),
    });
  }
  if (body.type === 'playback') {
    await setTrading('playback-latest', stored);
    const current = await getTrading('prepare-latest', null);
    const age = current?.receivedAt ? Date.now() - new Date(current.receivedAt).getTime() : Infinity;
    const sticky = current?.action === 'apply_rules' || current?.action === 'ask_bot' || current?.action === 'set_universe' || current?.action === 'cooldown_hours';
    const holdsCommand = current && current.type !== 'playback' && current.action && age < (sticky ? 1800000 : 180000);
    if (!holdsCommand) await setTrading('prepare-latest', stored);
    return NextResponse.json({ ok: true, stored, queued: false });
  }
  await setTrading('prepare-latest', stored);
  await setTrading('command-latest', stored);
  return NextResponse.json({ ok: true, stored, queued: true });
}

export async function GET(request: Request) {
  if (!isAdmin(request)) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const latest = await getTrading('prepare-latest', { pending: false });
  return NextResponse.json(latest);
}
