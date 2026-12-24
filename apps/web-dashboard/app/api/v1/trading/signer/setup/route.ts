import { NextResponse } from 'next/server';
import { generateEnvelope, loadPublicKey } from '@/lib/signer/key';
import { isAdmin, requireAdmin } from '@/lib/desk/auth';

export async function GET(request: Request) {
  if (!isAdmin(request)) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const { address, publicKey } = await loadPublicKey();
  return NextResponse.json({ hasKey: !!address, address, publicKey });
}

export async function POST(request: Request) {
  const auth = requireAdmin(request, '/api/v1/trading/signer/setup', { audit: true });
  if (!auth.ok) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const body = await request.json().catch(() => ({}));
  if (body.action === 'authorize') {
    const { setTrading, getTrading } = await import('@/lib/tradingStore');
    const current = await getTrading('signer', {});
    await setTrading('signer', { ...current, keyAuthorized: true, signingEnabled: true });
    return NextResponse.json({ ok: true, keyAuthorized: true, signingEnabled: true });
  }
  if (body.confirm !== 'GENERATE_TRADING_KEY') {
    return NextResponse.json({ error: 'confirm must be GENERATE_TRADING_KEY' }, { status: 400 });
  }
  if (!process.env.SIGNER_KEK) {
    return NextResponse.json({ error: 'SIGNER_KEK is not set on the server' }, { status: 500 });
  }
  try {
    const { address, publicKey } = await generateEnvelope();
    return NextResponse.json({
      ok: true,
      address,
      publicKey,
      note: 'Set this address as the RegularKey on the trading wallet in Xaman.',
    });
  } catch (e: any) {
    return NextResponse.json({ error: e.message || 'setup failed' }, { status: 500 });
  }
}
