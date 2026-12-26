import { NextResponse } from 'next/server';
import { requireMemberSession } from '@/lib/memberAuth';
import { createMemberRegularKeyPayload, pollMemberRegularKeyPayload } from '@/lib/memberAutoActions';
import { publicRequestOrigin, xamanAutoReturnUrl } from '@/lib/xamanReturnUrl';

export const dynamic = 'force-dynamic';

export async function GET(request: Request) {
  const auth = await requireMemberSession(request);
  if (!auth) return NextResponse.json({ error: 'Sign in with Xaman.' }, { status: 401 });
  const uuid = new URL(request.url).searchParams.get('uuid') || '';
  if (!uuid) return NextResponse.json({ error: 'Missing RegularKey request.' }, { status: 400 });
  const result = await pollMemberRegularKeyPayload(auth.member, uuid);
  if (!result.ok) {
    return NextResponse.json({
      error: result.error,
      code: result.code,
      expired: 'expired' in result ? result.expired : undefined,
      pending: 'pending' in result ? result.pending : undefined,
      signed: 'signed' in result ? result.signed : undefined,
    }, { status: result.status });
  }
  return NextResponse.json(result);
}

export async function POST(request: Request) {
  const auth = await requireMemberSession(request);
  if (!auth) return NextResponse.json({ error: 'Sign in with Xaman.' }, { status: 401 });
  const body = await request.json().catch(() => ({}));
  const action = body.action === 'revoke' ? 'revoke' : 'set';
  const origin = publicRequestOrigin(request);
  const returnUrl = origin ? xamanAutoReturnUrl(origin) : null;
  const result = await createMemberRegularKeyPayload(auth.member, action, { returnUrl });
  if (!result.ok) {
    return NextResponse.json({
      error: result.error,
      code: result.code,
      regularKey: 'regularKey' in result ? result.regularKey : undefined,
    }, { status: result.status });
  }
  return NextResponse.json(result);
}
