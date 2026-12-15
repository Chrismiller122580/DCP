import { NextResponse } from 'next/server';

let reasons: any[] = [
  { token: 'RLUSD', reason: 'Already held, up 0.05 XRP, between stop and TP', passed: false },
  { token: 'XAH', reason: 'Fully exited, trust line empty', passed: false },
];

export async function GET() {
  return NextResponse.json(reasons);
}

export async function POST(request: Request) {
  const body = await request.json();
  if (Array.isArray(body)) reasons = body;
  return NextResponse.json({ ok: true });
}
