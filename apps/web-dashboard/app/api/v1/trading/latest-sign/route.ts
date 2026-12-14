import { NextResponse } from 'next/server';

let latestSign: { url: string; label: string; expires?: string } | null = null;

export async function GET() {
  return NextResponse.json(latestSign || { url: null });
}

export async function POST(request: Request) {
  const body = await request.json();
  latestSign = {
    url: body.url,
    label: body.label || 'Sign in Xaman',
    expires: body.expires,
  };
  return NextResponse.json({ ok: true });
}
