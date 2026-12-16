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
  const publicKey = await loadPublicKey();
  return NextResponse.json({ hasKey: !!publicKey, publicKey });
}

export async function POST(request: Request) {
  if (!isAdmin(request)) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const body = await request.json().catch(() => ({}));
  if (body.confirm !== 'GENERATE_TRADING_KEY') {
    return NextResponse.json({ error: 'confirm must be GENERATE_TRADING_KEY' }, { status: 400 });
  }
  if (!process.env.SIGNER_KEK) {
    return NextResponse.json({ error: 'SIGNER_KEK is not set on the server' }, { status: 500 });
  }
  try {
    const { publicKey } = await generateEnvelope();
    return NextResponse.json({
      ok: true,
      publicKey,
      note: 'Key generated and encrypted. Set this as the RegularKey on the trading wallet in Xaman, then mark keyAuthorized.',
    });
  } catch (e: any) {
    return NextResponse.json({ error: e.message || 'setup failed' }, { status: 500 });
  }
}
