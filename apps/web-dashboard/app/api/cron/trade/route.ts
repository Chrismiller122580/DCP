import { NextResponse } from 'next/server';
import { runAuto } from '@/lib/trading/autoTrade';

export async function GET(request: Request) {
  const auth = request.headers.get('authorization');
  const cronSecret = process.env.CRON_SECRET;
  if (cronSecret && auth !== `Bearer ${cronSecret}`) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
  try {
    const result = await runAuto();
    return NextResponse.json({
      ok: true,
      bought: result.bought,
      token: result.token,
      reason: result.reason,
      hash: result.trade?.hash,
    });
  } catch (e: unknown) {
    const message = e instanceof Error ? e.message : 'trade failed';
    return NextResponse.json({ ok: false, error: message }, { status: 500 });
  }
}
