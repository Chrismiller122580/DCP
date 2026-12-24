import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import {
  adminLoginConfigured,
  hashAdminPassword,
  issueAdminSession,
  safeEqual,
  verifyEnvAdminCredentials,
} from '@/lib/desk/auth';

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
      try {
        return NextResponse.json({ success: true, token: issueAdminSession(user.email) });
      } catch {
        return NextResponse.json({ error: 'Admin session secret is not configured' }, { status: 503 });
      }
    }

    if (verifyEnvAdminCredentials(email, password)) {
      try {
        return NextResponse.json({ success: true, token: issueAdminSession(email) });
      } catch {
        return NextResponse.json({ error: 'Admin session secret is not configured' }, { status: 503 });
      }
    }

    if (!adminLoginConfigured() && !(user && stored && stored !== 'temp')) {
      return NextResponse.json({ error: 'Admin login is not configured' }, { status: 503 });
    }

    return NextResponse.json({ error: 'Invalid credentials' }, { status: 401 });
  } catch {
    return NextResponse.json({ error: 'Invalid request' }, { status: 400 });
  }
}
