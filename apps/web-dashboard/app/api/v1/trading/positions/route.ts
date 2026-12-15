import { NextResponse } from 'next/server';

let positions: any[] = [
  { token: 'RLUSD', amount: '3.90374998636949', issuer: 'rMxCKbEDwqr76QuheSUMdEGf4B9xJ8m5De' },
];

export async function GET() {
  return NextResponse.json(positions);
}

export async function POST(request: Request) {
  const body = await request.json();
  if (Array.isArray(body)) positions = body;
  return NextResponse.json({ ok: true });
}
