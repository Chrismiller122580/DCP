import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { createHash } from 'crypto';

const DEFAULT_EMAIL = 'Cortlandblackstone@gmail.com';

function hashPassword(password: string) {
  return createHash('sha256').update('dcp:' + password).digest('hex');
}

export async function POST(request: Request) {
  try {
    const body = await request.json();
    const { email, password } = body;
    if (!email || !password) {
      return NextResponse.json({ error: 'Invalid credentials' }, { status: 401 });
    }

    const user = await prisma.user.findUnique({ where: { email } });
    if (user && user.passwordHash && user.passwordHash !== 'temp') {
      if (user.passwordHash === hashPassword(password)) {
        return NextResponse.json({ success: true, token: 'temp-admin-token' });
      }
      return NextResponse.json({ error: 'Invalid credentials' }, { status: 401 });
    }

    // Fallback only while the Neon hash is still the placeholder
    if (email === DEFAULT_EMAIL && password === '1234567') {
      return NextResponse.json({
        success: true,
        token: 'temp-admin-token',
        message: 'Change this password in Profile.',
      });
    }

    return NextResponse.json({ error: 'Invalid credentials' }, { status: 401 });
  } catch {
    return NextResponse.json({ error: 'Invalid request' }, { status: 400 });
  }
}
