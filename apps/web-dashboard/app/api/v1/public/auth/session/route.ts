import { NextResponse } from 'next/server';
import { publicMember, publicService } from '@/lib/publicDesk';
import { requireMemberSession } from '@/lib/memberAuth';

export const dynamic = 'force-dynamic';

export async function GET(request: Request) {
  const auth = await requireMemberSession(request);
  if (!auth) return NextResponse.json({ error: 'Sign in with Xaman.' }, { status: 401 });
  return NextResponse.json({
    member: publicMember(auth.member),
    service: publicService(auth.desk),
  });
}
