import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { isAdmin } from '@/lib/desk/auth';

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
