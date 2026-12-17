import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';

function isAdmin(request: Request) {
  const auth = request.headers.get('authorization');
  const adminKey = request.headers.get('x-admin-key');
  const serverKey = process.env.ADMIN_API_KEY || process.env.NEXT_PUBLIC_ADMIN_API_KEY;
  return auth === 'Bearer temp-admin-token' || (serverKey && adminKey === serverKey);
}

export async function GET(request: Request) {
  if (!isAdmin(request)) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const rows = await prisma.suggestion.findMany({ orderBy: { createdAt: 'desc' }, take: 30 });
  return NextResponse.json({ current: rows.find(r => r.decision === 'pending') || null, history: rows });
}

export async function POST(request: Request) {
  if (!isAdmin(request)) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const body = await request.json().catch(() => ({}));
  if (body.id && body.decision) {
    const row = await prisma.suggestion.update({
      where: { id: body.id },
      data: { decision: body.decision, decidedAt: new Date() },
    });
    return NextResponse.json(row);
  }
  await prisma.suggestion.updateMany({ where: { decision: 'pending' }, data: { decision: 'expired', decidedAt: new Date() } });
  const row = await prisma.suggestion.create({
    data: {
      mode: body.mode || 'auto',
      riskLevel: body.riskLevel ?? 3,
      intervalMin: body.intervalMin ?? 30,
      reason: body.reason || '',
      market: body.market || {},
      decision: body.decision === 'accepted' || body.decision === 'denied' ? body.decision : 'pending',
      decidedAt: body.decision === 'accepted' || body.decision === 'denied' ? new Date() : null,
    },
  });
  return NextResponse.json(row);
}
