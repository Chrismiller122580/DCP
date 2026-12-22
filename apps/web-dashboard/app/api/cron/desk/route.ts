import { NextResponse } from 'next/server';
import { isCronAuthorized } from '@/lib/desk/auth';
import { resolveDeskMode } from '@/lib/desk/mode';
import { runDeskCycle } from '@/lib/desk/run';
import { dispatchDeskEvents } from '@/lib/desk/webhook';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

export async function GET(request: Request) {
  if (!isCronAuthorized(request)) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
  try {
    const decision = await runDeskCycle();
    return NextResponse.json({
      ok: true,
      mode: decision.mode,
      at: decision.at,
      submitted: decision.submitted,
      plannedEntry: decision.plannedEntry?.token || null,
      exitsDue: decision.exits.filter((e) => e.exitDue).map((e) => ({ token: e.token, triggers: e.exitTriggers })),
      globalBlocks: decision.globalBlocks,
      scanCount: decision.scan.length,
      notes: decision.notes,
    });
  } catch (e: unknown) {
    const message = e instanceof Error ? e.message : 'desk cron failed';
    const mode = await resolveDeskMode().catch(() => 'shadow' as const);
    await dispatchDeskEvents(mode, [{ type: 'cron_error', at: new Date().toISOString(), detail: { error: message } }]);
    return NextResponse.json({ ok: false, error: message }, { status: 500 });
  }
}
