import { NextResponse } from 'next/server';
import { isCronAuthorized } from '@/lib/desk/auth';

export async function GET(request: Request) {
  if (!isCronAuthorized(request)) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const base = process.env.NEXT_PUBLIC_APP_URL || 'https://www.directconnectpay.com';
  const res = await fetch(`${base}/api/v1/trading/sweep`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-admin-key': process.env.ADMIN_API_KEY || '',
    },
    body: JSON.stringify({ confirm: 'SWEEP_PROCEEDS' }),
  });
  const data = await res.json().catch(() => ({}));
  return NextResponse.json({ ok: res.ok, status: res.status, data });
}
