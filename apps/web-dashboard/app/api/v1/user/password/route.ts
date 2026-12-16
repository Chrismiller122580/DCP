import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { createHash } from 'crypto';

const DEFAULT_EMAIL = 'Cortlandblackstone@gmail.com';

function hashPassword(password: string) {
  return createHash('sha256').update('dcp:' + password).digest('hex');
}

function isAdmin(request: Request) {
  const auth = request.headers.get('authorization');
  return auth === 'Bearer temp-admin-token';
}

export async function POST(request: Request) {
  if (!isAdmin(request)) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  try {
    const { currentPassword, newPassword } = await request.json();
    if (!newPassword || String(newPassword).length < 8) {
      return NextResponse.json({ error: 'New password must be at least 8 characters' }, { status: 400 });
    }

    let user = await prisma.user.findUnique({ where: { email: DEFAULT_EMAIL } });
    if (!user) {
      user = await prisma.user.create({
        data: { email: DEFAULT_EMAIL, passwordHash: 'temp' },
      });
    }

    const hasRealHash = user.passwordHash && user.passwordHash !== 'temp';
    if (hasRealHash) {
      if (user.passwordHash !== hashPassword(currentPassword || '')) {
        return NextResponse.json({ error: 'Current password is wrong' }, { status: 401 });
      }
    } else if (currentPassword !== '1234567') {
      return NextResponse.json({ error: 'Current password is wrong' }, { status: 401 });
    }

    await prisma.user.update({
      where: { id: user.id },
      data: { passwordHash: hashPassword(newPassword) },
    });

    return NextResponse.json({ ok: true });
  } catch (e: any) {
    return NextResponse.json({ error: e.message || 'password failed' }, { status: 500 });
  }
}
