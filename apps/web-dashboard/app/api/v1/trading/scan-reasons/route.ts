import { NextResponse } from 'next/server';

let reasons: any[] = [
  { token: 'CRYPTO', reason: '24h volume 148 XRP < 5,000; 24h move -0.1% outside +3 to +12%', passed: false },
  { token: 'RLUSD', reason: 'meets signal (+5.5% 24h) but already held', passed: false },
  { token: 'FUZZY', reason: '24h move -2.1% outside +3 to +12%', passed: false },
  { token: 'MAG', reason: '24h volume 548 XRP < 5,000; 24h move -0.2% outside +3 to +12%', passed: false },
  { token: 'XPM', reason: '24h volume 566 XRP < 5,000; 24h move -0.2% outside +3 to +12%', passed: false },
  { token: 'ARMY', reason: '24h move -1.0% outside +3 to +12%', passed: false },
  { token: 'PHNIX', reason: '24h move -2.0% outside +3 to +12%', passed: false },
  { token: 'EVR', reason: 'AMM pool 121,250 XRP < 150,000; 24h move -3.5% outside +3 to +12%', passed: false },
  { token: 'DROP', reason: 'AMM pool 115,276 XRP < 150,000; 24h move -1.9% outside +3 to +12%', passed: false },
  { token: 'XAH', reason: 'AMM pool 109,897 XRP < 150,000; 24h move -7.6% outside +3 to +12%', passed: false },
  { token: 'rCODE', reason: 'AMM pool 103,376 XRP < 150,000; 24h volume 0 XRP < 5,000', passed: false },
  { token: 'BCHAMP', reason: 'AMM pool 99,859 XRP < 150,000; 24h volume 1,856 XRP < 5,000', passed: false },
];

export async function GET() {
  return NextResponse.json(reasons);
}

export async function POST(request: Request) {
  const body = await request.json();
  if (Array.isArray(body)) reasons = body;
  return NextResponse.json({ ok: true });
}
