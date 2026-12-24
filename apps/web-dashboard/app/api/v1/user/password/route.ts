import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { hashAdminPassword, isAdmin, safeEqual } from '@/lib/desk/auth';

function adminEmail() {
  return (process.env.ADMIN_EMAIL || 'Cortlandblackstone@gmail.com').trim();
}

export async function POST(request: Request) {
  if (!isAdmin(request)) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  try {
    const { currentPassword, newPassword } = await request.json();
    if (!newPassword || String(newPassword).length < 8) {
      return NextResponse.json({ error: 'New password must be at least 8 characters' }, { status: 400 });
    }

    const email = adminEmail();
    let user = await prisma.user.findUnique({ where: { email } });
    if (!user) {
      user = await prisma.user.create({
        data: { email, passwordHash: 'temp' },
      });
    }

    const current = String(currentPassword || '');
    const hasRealHash = user.passwordHash && user.passwordHash !== 'temp';
    if (hasRealHash) {
      if (!safeEqual(user.passwordHash, hashAdminPassword(current))) {
        return NextResponse.json({ error: 'Current password is wrong' }, { status: 401 });
      }
    } else if (!process.env.ADMIN_PASSWORD || !safeEqual(current, process.env.ADMIN_PASSWORD)) {
      return NextResponse.json({ error: 'Current password is wrong' }, { status: 401 });
    }

    await prisma.user.update({
      where: { id: user.id },
      data: { passwordHash: hashAdminPassword(newPassword) },
    });

    return NextResponse.json({ ok: true });
  } catch (e: any) {
    return NextResponse.json({ error: e.message || 'password failed' }, { status: 500 });
  }
}
