import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { isAdmin } from '@/lib/desk/auth';
import { ADMIN_USER_PUBLIC_SELECT, payloadHasPasswordHash, publicAdminUsers } from '@/lib/adminUsers';

export async function GET(request: Request) {
  if (!isAdmin(request)) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  try {
    const users = await prisma.user.findMany({
      select: ADMIN_USER_PUBLIC_SELECT,
      orderBy: { createdAt: 'desc' },
    });
    const body = publicAdminUsers(users);
    if (payloadHasPasswordHash(body)) {
      return NextResponse.json({ error: 'Refusing to return password hashes.' }, { status: 500 });
    }
    return NextResponse.json(body);
  } catch (e: any) {
    return NextResponse.json({ error: e.message || 'users failed' }, { status: 500 });
  }
}
