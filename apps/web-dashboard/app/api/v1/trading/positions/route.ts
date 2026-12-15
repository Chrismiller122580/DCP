import { NextResponse } from 'next/server';

let positions: any[] = [
  { token: 'XAH', amount: '0', issuer: 'rswh1fvyLqHiN1u1p5b5m5d5m5d5m5d5m5' },
];

export async function GET() {
  return NextResponse.json(positions);
}

export async function POST(request: Request) {
  const body = await request.json();
  if (Array.isArray(body)) positions = body;
  return NextResponse.json({ ok: true });
}
