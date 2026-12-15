import { NextResponse } from 'next/server';

let recent: any[] = [
  { time: '11:22:10 PM', type: 'OfferCreate', hash: '26EC45B2…', status: 'Success' },
  { time: '10:15:41 PM', type: 'Payment', hash: '14666065…', status: 'Success' },
  { time: '10:14:50 PM', type: 'Payment', hash: 'E89BC265…', status: 'Success' },
];

export async function GET() {
  return NextResponse.json(recent);
}

export async function POST(request: Request) {
  const body = await request.json();
  if (Array.isArray(body)) recent = body;
  return NextResponse.json({ ok: true });
}
