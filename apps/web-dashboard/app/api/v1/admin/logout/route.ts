import { NextResponse } from 'next/server';
import { clearAdminSessionCookie } from '@/lib/desk/auth';

export const dynamic = 'force-dynamic';

export async function POST() {
  return clearAdminSessionCookie(NextResponse.json({ ok: true }));
}
