import { NextResponse } from 'next/server';
import { requireMemberSession } from '@/lib/memberAuth';
import { loadMemberFeeLedger } from '@/lib/memberFees';
import { confirmMemberFeeTopup, createMemberFeeTopupPayload } from '@/lib/memberAutoActions';

export const dynamic = 'force-dynamic';

export async function GET(request: Request) {
  const auth = await requireMemberSession(request);
  if (!auth) return NextResponse.json({ error: 'Sign in with Xaman.' }, { status: 401 });
  const uuid = new URL(request.url).searchParams.get('uuid') || '';
  if (uuid) {
    const confirmed = await confirmMemberFeeTopup(auth.member, uuid);
    if (!confirmed.ok) {
      return NextResponse.json({ error: confirmed.error, code: confirmed.code }, { status: confirmed.status });
    }
    return NextResponse.json(confirmed);
  }
  return NextResponse.json({ ok: true, fees: await loadMemberFeeLedger(auth.member.id) });
}

export async function POST(request: Request) {
  const auth = await requireMemberSession(request);
  if (!auth) return NextResponse.json({ error: 'Sign in with Xaman.' }, { status: 401 });
  const body = await request.json().catch(() => ({}));
  if (typeof body.uuid === 'string' && body.uuid) {
    const confirmed = await confirmMemberFeeTopup(auth.member, body.uuid);
    if (!confirmed.ok) {
      return NextResponse.json({ error: confirmed.error, code: confirmed.code }, { status: confirmed.status });
    }
    return NextResponse.json(confirmed);
  }
  const result = await createMemberFeeTopupPayload(auth.member, Number(body.xrp));
  if (!result.ok) {
    return NextResponse.json({ error: result.error, code: result.code }, { status: result.status });
  }
  return NextResponse.json(result);
}
