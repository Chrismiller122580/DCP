import { NextResponse } from 'next/server';
import { requireMemberSession } from '@/lib/memberAuth';
import { memberAutoSnapshot, updateMemberAutoSettings } from '@/lib/memberAutoActions';

export const dynamic = 'force-dynamic';

export async function GET(request: Request) {
  const auth = await requireMemberSession(request);
  if (!auth) return NextResponse.json({ error: 'Sign in with Xaman.' }, { status: 401 });
  return NextResponse.json(await memberAutoSnapshot(auth.member));
}

export async function POST(request: Request) {
  const auth = await requireMemberSession(request);
  if (!auth) return NextResponse.json({ error: 'Sign in with Xaman.' }, { status: 401 });
  const body = await request.json().catch(() => ({}));
  const result = await updateMemberAutoSettings(auth.member, body);
  if (!result.ok) {
    return NextResponse.json({ error: result.error, code: result.code, config: result.config }, { status: result.status });
  }
  return NextResponse.json({ ok: true, ...(await memberAutoSnapshot(auth.member)), config: result.config });
}
