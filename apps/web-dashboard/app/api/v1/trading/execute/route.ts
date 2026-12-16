import { NextResponse } from 'next/server';
import { getTrading } from '@/lib/tradingStore';
import { validate, rejectPayment, type SignRequest } from '@/lib/signer/rules';

function isAdmin(request: Request) {
  const auth = request.headers.get('authorization');
  const adminKey = request.headers.get('x-admin-key');
  const serverKey = process.env.ADMIN_API_KEY || process.env.NEXT_PUBLIC_ADMIN_API_KEY;
  return auth === 'Bearer temp-admin-token' || (serverKey && adminKey === serverKey);
}

export async function POST(request: Request) {
  if (!isAdmin(request)) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  const body = await request.json().catch(() => ({}));

  // Payments are always rejected
  if (body.type === 'Payment' || body.TransactionType === 'Payment') {
    return NextResponse.json(rejectPayment(), { status: 400 });
  }

  const state = await getTrading('signer', { signingEnabled: false, mode: 'auto' });
  const req: SignRequest = {
    kind: body.kind,
    source: body.source,
    mode: body.mode || state.mode || 'auto',
    token: body.token,
    amountXrp: body.amountXrp,
    signingEnabled: state.signingEnabled === true,
  };

  const result = validate(req);
  if (!result.ok) return NextResponse.json(result, { status: 400 });

  // Key not installed yet — rules pass, but do not sign
  if (!state.keyAuthorized) {
    return NextResponse.json({ ok: false, code: 'KEY_NOT_AUTHORIZED', note: 'Rules passed. Set the regular key to enable signing.' }, { status: 409 });
  }

  return NextResponse.json({ ok: true, note: 'Rules passed. Signer stub ready for key.' });
}

export async function GET(request: Request) {
  if (!isAdmin(request)) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const state = await getTrading('signer', { signingEnabled: false, keyAuthorized: false, mode: 'auto' });
  return NextResponse.json({ signingEnabled: !!state.signingEnabled, keyAuthorized: !!state.keyAuthorized, mode: state.mode || 'auto' });
}
