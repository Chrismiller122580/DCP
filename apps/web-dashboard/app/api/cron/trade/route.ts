import { NextResponse } from 'next/server';
import { runAuto } from '@/lib/trading/autoTrade';
import { watchExits } from '@/lib/trading/watchExit';
import { publishNotification } from '@/lib/publishNotification';

export async function GET(request: Request) {
  const auth = request.headers.get('authorization');
  const cronSecret = process.env.CRON_SECRET;
  if (cronSecret && auth !== `Bearer ${cronSecret}`) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
  let exits: { token?: string; action: string }[] = [];
  try {
    exits = await watchExits();
  } catch (e: unknown) {
    exits = [{ action: e instanceof Error ? e.message : 'exit check failed' }];
  }
  try {
    const result = await runAuto();
    for (const row of exits) {
      if (String(row.action || '').startsWith('sold')) {
        await publishNotification('Sold', `${row.token || 'Token'} · ${row.action}`);
      }
    }
    if (result.bought && result.trade) {
      await publishNotification('Bought', `${result.trade.token} · ${result.trade.xrp} XRP`);
    }
    return NextResponse.json({
      ok: true,
      exits,
      bought: result.bought,
      token: result.token,
      reason: result.reason,
      hash: result.trade?.hash,
    });
  } catch (e: unknown) {
    const message = e instanceof Error ? e.message : 'trade failed';
    return NextResponse.json({ ok: false, exits, error: message }, { status: 500 });
  }
}