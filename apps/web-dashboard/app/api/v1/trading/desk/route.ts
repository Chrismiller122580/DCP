import { NextResponse } from 'next/server';
import { isAdmin } from '@/lib/desk/auth';
import { resolveDeskMode } from '@/lib/desk/mode';
import { LEVEL5 } from '@/lib/desk/rules';
import { getTrading } from '@/lib/tradingStore';

export const dynamic = 'force-dynamic';

export async function GET(request: Request) {
  if (!isAdmin(request)) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const [latest, log, state, modeFlag, botReasons, botPositions, botStatus] = await Promise.all([
    getTrading('desk-shadow-latest', null),
    getTrading('desk-shadow-log', []),
    getTrading('desk-shadow-state', null),
    getTrading('desk-mode', { mode: 'shadow' }),
    getTrading('scan-reasons', []),
    getTrading('positions', []),
    getTrading('status', {}),
  ]);
  const mode = await resolveDeskMode();
  return NextResponse.json({
    mode,
    envDeskMode: process.env.DESK_MODE || null,
    storedMode: modeFlag,
    rules: LEVEL5,
    latest,
    log: Array.isArray(log) ? log.slice(0, 24) : [],
    state,
    bot: {
      scanReasons: botReasons,
      positions: botPositions,
      lastPanelAction: botStatus?.last_panel_action || null,
      asOf: botStatus?.as_of || null,
    },
    compareHint: 'Diff latest.parity.dcpPassed vs latest.parity.botPassed, and latest.exits vs bot positions.',
  });
}
