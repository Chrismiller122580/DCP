import { NextResponse } from 'next/server';

// Stores the latest prepare request so the bot can poll and act on it.
let latest: any = null;

export async function POST(request: Request) {
  const body = await request.json().catch(() => ({}));
  latest = { ...body, receivedAt: new Date().toISOString() };
  console.log('Prepare stored:', latest);
  return NextResponse.json({ ok: true, stored: latest });
}

export async function GET() {
  return NextResponse.json(latest || { pending: false });
}
