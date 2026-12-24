import { NextResponse } from 'next/server';
import { runAuto } from '@/lib/trading/autoTrade';
import { isAdmin } from '@/lib/desk/auth';

export async function GET(request: Request) {
  if (!isAdmin(request)) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  try {
    const { quotes, rules, mode, at, last } = await runAuto({ dry: true });
    return NextResponse.json({ quotes, rules, mode, at, last, bought: false });
  } catch (e: unknown) {
    const message = e instanceof Error ? e.message : 'quote failed';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

export async function POST(request: Request) {
  if (!isAdmin(request)) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const body = await request.json().catch(() => ({}));
  try {
    const result = await runAuto({ token: body.token });
    return NextResponse.json(result);
  } catch (e: unknown) {
    const message = e instanceof Error ? e.message : 'trade failed';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
