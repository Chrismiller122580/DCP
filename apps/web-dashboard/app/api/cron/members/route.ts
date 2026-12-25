import { NextResponse } from 'next/server';
import { isCronAuthorized } from '@/lib/desk/auth';
import { runMemberShadowScan } from '@/lib/memberScan';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

export async function GET(request: Request) {
  if (!isCronAuthorized(request)) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
  try {
    const result = await runMemberShadowScan();
    return NextResponse.json({
      ok: true,
      at: result.at,
      scanned: result.members.filter((row) => !row.skipped).length,
      skipped: result.members.filter((row) => row.skipped).length,
      submitted: result.members.filter((row) => row.submitted).map((row) => row.memberId),
      members: result.members,
    });
  } catch (e: unknown) {
    const message = e instanceof Error ? e.message : 'member scan failed';
    return NextResponse.json({ ok: false, error: message }, { status: 500 });
  }
}
