import { NextResponse } from 'next/server';
import { isAdmin } from '@/lib/desk/auth';

export async function POST(request: Request) {
  if (!isAdmin(request)) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
  const body = await request.json();
  return NextResponse.json({ autoTrade: body.autoTrade });
}
