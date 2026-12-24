import { NextResponse } from 'next/server';
import { requireMemberSession } from '@/lib/memberAuth';
import { memberAutoSnapshot, provisionMemberSigner } from '@/lib/memberAutoActions';

export const dynamic = 'force-dynamic';

export async function GET(request: Request) {
  const auth = await requireMemberSession(request);
  if (!auth) return NextResponse.json({ error: 'Sign in with Xaman.' }, { status: 401 });
  return NextResponse.json(await memberAutoSnapshot(auth.member));
}

export async function POST(request: Request) {
  const auth = await requireMemberSession(request);
  if (!auth) return NextResponse.json({ error: 'Sign in with Xaman.' }, { status: 401 });
  const result = await provisionMemberSigner(auth.member);
  if (!result.ok) return NextResponse.json({ error: result.error }, { status: result.status });
  return NextResponse.json({
    ok: true,
    address: result.address,
    publicKey: result.publicKey,
    config: result.config,
    note: 'Approve this RegularKey in Xaman. The automated signer cannot set or clear it.',
  });
}
