import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import {
  adminLoginConfigured,
  applyAdminSessionCookie,
  hashAdminPassword,
  issueAdminSession,
  safeEqual,
  verifyEnvAdminCredentials,
} from '@/lib/desk/auth';

function sessionResponse(email: string) {
  try {
    const token = issueAdminSession(email);
    return applyAdminSessionCookie(NextResponse.json({ success: true }), token);
  } catch {
    return NextResponse.json({ error: 'Admin session secret is not configured' }, { status: 503 });
  }
}

export async function POST(request: Request) {
  try {
    const body = await request.json();
    const email = String(body.email || '').trim();
    const password = String(body.password || '');
    if (!email || !password) {
      return NextResponse.json({ error: 'Invalid credentials' }, { status: 401 });
    }

    let user = null;
    try {
      user = await prisma.user.findUnique({ where: { email } });
    } catch {
      user = null;
    }

    const stored = user?.passwordHash || '';
    if (user && stored && stored !== 'temp' && safeEqual(stored, hashAdminPassword(password))) {
      return sessionResponse(user.email);
    }

    if (verifyEnvAdminCredentials(email, password)) {
      return sessionResponse(email);
    }

    if (!adminLoginConfigured() && !(user && stored && stored !== 'temp')) {
      return NextResponse.json({ error: 'Admin login is not configured' }, { status: 503 });
    }

    return NextResponse.json({ error: 'Invalid credentials' }, { status: 401 });
  } catch {
    return NextResponse.json({ error: 'Invalid request' }, { status: 400 });
  }
}
