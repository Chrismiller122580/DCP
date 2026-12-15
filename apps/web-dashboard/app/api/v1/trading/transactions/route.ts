import { NextResponse } from 'next/server';

let recent: any[] = [
  { time: '7:31 PM', type: 'OfferCreate', hash: 'FE9C32C8…', status: 'Success' },
  { time: '6:22 PM', type: 'OfferCreate', hash: '26EC45B2…', status: 'Success' },
  { time: '5:15 PM', type: 'Payment', hash: '14666065…', status: 'Success' },
  { time: '5:14 PM', type: 'Payment', hash: 'E89BC265…', status: 'Success' },
  { time: '5:14 PM', type: 'OfferCreate', hash: 'ED8E78F9…', status: 'Success' },
];

export async function GET() {
  return NextResponse.json(recent);
}

export async function POST(request: Request) {
  const body = await request.json();
  if (Array.isArray(body)) recent = body;
  return NextResponse.json({ ok: true });
}
