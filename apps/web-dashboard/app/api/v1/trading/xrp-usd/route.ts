import { NextResponse } from 'next/server';

export async function GET() {
  try {
    const res = await fetch('https://api.kraken.com/0/public/Ticker?pair=XRPUSD', { cache: 'no-store' });
    const data = await res.json();
    const row = data?.result?.XXRPZUSD || Object.values(data?.result || {})[0] as { c?: string[] } | undefined;
    const usd = Number(row?.c?.[0]);
    if (!usd) return NextResponse.json({ usd: null }, { status: 502 });
    return NextResponse.json({ usd });
  } catch {
    return NextResponse.json({ usd: null }, { status: 502 });
  }
}
