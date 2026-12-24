import { NextResponse } from 'next/server';
import { requireMemberSession } from '@/lib/memberAuth';
import { verifyMemberRegularKey } from '@/lib/memberAutoActions';

export const dynamic = 'force-dynamic';

export async function POST(request: Request) {
  const auth = await requireMemberSession(request);
  if (!auth) return NextResponse.json({ error: 'Sign in with Xaman.' }, { status: 401 });
  const result = await verifyMemberRegularKey(auth.member);
  if (!result.ok) {
    return NextResponse.json({
      error: result.error,
      code: result.code,
      ledgerRegularKey: 'ledgerRegularKey' in result ? result.ledgerRegularKey : undefined,
      expectedRegularKey: 'expectedRegularKey' in result ? result.expectedRegularKey : undefined,
      config: result.config,
    }, { status: result.status });
  }
  return NextResponse.json(result);
}
