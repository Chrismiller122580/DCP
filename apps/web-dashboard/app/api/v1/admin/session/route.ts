import { NextResponse } from 'next/server';
import { authenticateAdmin, readAdminSessionCookie, verifyAdminSession } from '@/lib/desk/auth';

export const dynamic = 'force-dynamic';

export async function GET(request: Request) {
  const auth = authenticateAdmin(request);
  if (!auth.ok) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const session = verifyAdminSession(readAdminSessionCookie(request));
  return NextResponse.json({
    ok: true,
    method: auth.method,
    email: session?.email || null,
  });
}
