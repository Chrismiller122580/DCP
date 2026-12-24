import { NextResponse } from 'next/server';
import { getTrading, setTrading } from '@/lib/tradingStore';
import { isAdmin } from '@/lib/desk/auth';

const FALLBACK: any[] = [];

function rowsOf(body: any): any[] | null {
  if (Array.isArray(body)) return body;
  if (Array.isArray(body?.reasons)) return body.reasons;
  return null;
}

function sentAt(body: any) {
  const raw = body?.at || body?.scannedAt || body?.as_of;
  if (!raw) return new Date().toISOString();
  const d = new Date(raw);
  return Number.isNaN(d.getTime()) ? new Date().toISOString() : d.toISOString();
}

export async function GET(request: Request) {
  if (!isAdmin(request)) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const reasons = await getTrading('scan-reasons', FALLBACK);
  if (!Array.isArray(reasons)) return NextResponse.json([]);
  if (reasons.every((row) => row?.at)) return NextResponse.json(reasons);
  const status = await getTrading('status', {});
  const at = status?.as_of || status?.scannedAt || null;
  if (!at) return NextResponse.json(reasons);
  const stamped = reasons.map((row) => (row?.at ? row : { ...row, at }));
  await setTrading('scan-reasons', stamped);
  return NextResponse.json(stamped);
}

export async function POST(request: Request) {
  if (!isAdmin(request)) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const body = await request.json().catch(() => null);
  const incoming = rowsOf(body);
  if (!incoming) return NextResponse.json({ ok: false }, { status: 400 });
  const at = sentAt(body);
  const prev = await getTrading('scan-reasons', FALLBACK);
  const prevBy = new Map<string, any>();
  if (Array.isArray(prev)) {
    for (const row of prev) prevBy.set(String(row?.token || ''), row);
  }
  const stamped = incoming.map((row) => {
    const token = String(row?.token || '');
    const old = prevBy.get(token);
    const unchanged = old && old.reason === row?.reason && old.passed === row?.passed && old.at;
    const rowAt = row?.at || row?.scannedAt || (unchanged ? old.at : at);
    return { ...row, at: rowAt };
  });
  await setTrading('scan-reasons', stamped);
  return NextResponse.json({ ok: true, at });
}
