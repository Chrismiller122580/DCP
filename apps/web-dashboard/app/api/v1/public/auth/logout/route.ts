import { NextResponse } from 'next/server';
import { clearMemberSessionCookie } from '@/lib/memberSession';

export async function POST() {
  return clearMemberSessionCookie(NextResponse.json({ ok: true }));
}
