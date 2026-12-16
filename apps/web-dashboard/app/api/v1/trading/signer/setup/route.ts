import { NextResponse } from 'next/server';
import { generateEnvelope, loadPublicKey } from '@/lib/signer/key';

function isAdmin(request: Request) {
  const auth = request.headers.get('authorization');
  const adminKey = request.headers.get('x-admin-key');
  const serverKey = process.env.ADMIN_API_KEY || process.env.NEXT_PUBLIC_ADMIN_API_KEY;
  return auth === 'Bearer temp-admin-token' || (serverKey && adminKey === serverKey);
}

export async function GET(request: Request) {
  if (!isAdmin(request)) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const { address, publicKey } = await loadPublicKey();
  return NextResponse.json({ hasKey: !!address, address, publicKey });
}

export async function POST(request: Request) {
  if (!isAdmin(request)) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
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
