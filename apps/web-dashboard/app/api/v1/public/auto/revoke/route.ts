import { NextResponse } from 'next/server';
import { requireMemberSession } from '@/lib/memberAuth';
import { createMemberRegularKeyPayload } from '@/lib/memberAutoActions';
import { publicRequestOrigin, xamanAutoReturnUrl } from '@/lib/xamanReturnUrl';

export const dynamic = 'force-dynamic';

export async function POST(request: Request) {
  const auth = await requireMemberSession(request);
  if (!auth) return NextResponse.json({ error: 'Sign in with Xaman.' }, { status: 401 });
  const origin = publicRequestOrigin(request);
  const returnUrl = origin ? xamanAutoReturnUrl(origin) : null;
  const result = await createMemberRegularKeyPayload(auth.member, 'revoke', { returnUrl });
  if (!result.ok) {
    return NextResponse.json({ error: result.error, code: result.code }, { status: result.status });
  }
  return NextResponse.json(result);
}
