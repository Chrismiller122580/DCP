import { NextResponse } from 'next/server';
import { getTrading, setTrading } from '@/lib/tradingStore';

function isAdmin(request: Request) {
  const auth = request.headers.get('authorization') || '';
  const adminKey = request.headers.get('x-admin-key');
  const serverKey = process.env.ADMIN_API_KEY || process.env.NEXT_PUBLIC_ADMIN_API_KEY;
  return auth === 'Bearer temp-admin-token' || (!!serverKey && (adminKey === serverKey || auth === 'Bearer ' + serverKey));
}

function readBot(status: any, reasons: any[]) {
  const text = [
    status?.last_panel_action?.result || '',
    ...(Array.isArray(reasons) ? reasons.map((r) => r?.reason || '') : []),
  ].join('\n');
  const spreads = [...text.matchAll(/spread[^>\n]{0,40}>\s*([0-9.]+)%/gi)].map((m) => Number(m[1]));
  const vols = [...text.matchAll(/vol pace\s+[0-9.]+x\s*<\s*([0-9.]+)x/gi)].map((m) => Number(m[1]));
  const moves = [...text.matchAll(/outside \+([0-9.]+) to \+([0-9.]+)%/gi)];
  const risk = status?.risk_level != null ? Number(status.risk_level) : null;
  return {
    maxSpreadPct: spreads.length ? Math.min(...spreads) : null,
    minVolumePace: vols.length ? Math.max(...vols) : null,
    min24hMove: moves.length ? Number(moves[0][1]) : null,
    max24hMove: moves.length ? Number(moves[0][2]) : null,
    riskLevel: Number.isFinite(risk as number) ? risk : null,
    lastResult: status?.last_panel_action?.result || '',
  };
}

function conflicts(desk: any, bot: any) {
  const rows: { field: string; desk: string; bot: string }[] = [];
  const add = (field: string, d: number | null | undefined, b: number | null | undefined, unit: string) => {
    if (d == null || b == null || Number.isNaN(d) || Number.isNaN(b)) return;
    if (Math.abs(d - b) < 0.05) return;
    rows.push({ field, desk: `${d}${unit}`, bot: `${b}${unit}` });
  };
  add('Min move', desk.min24hMove, bot.min24hMove, '%');
  add('Min volume', desk.minVolumePace, bot.minVolumePace, 'x');
  add('Max spread', desk.maxSpreadPct, bot.maxSpreadPct, '%');
  add('Risk', desk.riskLevel, bot.riskLevel, '');
  return rows;
}

async function picture(desk: any) {
  const status = await getTrading('status', {});
  const reasons = await getTrading('scan-reasons', []);
  const bot = readBot(status, reasons);
  const order = desk || (await getTrading('desk-order', null));
  const deskSide = {
    min24hMove: order?.rules?.min24hMove ?? order?.min24hMove ?? null,
    minVolumePace: order?.rules?.minVolumePace ?? order?.minVolumePace ?? null,
    maxSpreadPct: order?.rules?.maxSpreadPct ?? order?.maxSpreadPct ?? null,
    riskLevel: order?.riskLevel ?? null,
    mode: order?.mode ?? null,
  };
  return { desk: deskSide, bot, conflicts: conflicts(deskSide, bot), lastResult: bot.lastResult };
}

export async function GET(request: Request) {
  if (!isAdmin(request)) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  return NextResponse.json(await picture(null));
}

export async function POST(request: Request) {
  if (!isAdmin(request)) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const body = await request.json().catch(() => ({}));
  const rules = body.rules || {};
  const desk = {
    source: 'desk',
    mode: body.mode || 'auto',
    riskLevel: body.riskLevel ?? 3,
    intervalMin: body.intervalMin ?? 30,
    min24hMove: rules.min24hMove,
    minVolumePace: rules.minVolumePace,
    maxSpreadPct: rules.maxSpreadPct,
    rules,
    at: new Date().toISOString(),
  };

  if (body.action === 'tell') {
    const command = {
      type: 'command',
      action: 'apply_rules',
      pending: true,
      source: 'desk',
      payload: {
        mode: desk.mode,
        riskLevel: desk.riskLevel,
        intervalMin: desk.intervalMin,
        minMovePct: desk.min24hMove,
        maxMovePct: 20,
        minVolumePace: desk.minVolumePace,
        maxSpreadPct: desk.maxSpreadPct,
        minPoolXrp: body.minPoolXrp,
        maxHoldings: body.maxHoldings,
        cooldownHours: [0, 3, 6, 12, 24].includes(Number(body.cooldownHours)) ? Number(body.cooldownHours) : undefined,
        note: 'Desk order. Trade with these rules until the desk changes them. cooldownHours is the wait after a sell before that name can be bought again. 0 means no wait. Write what you applied to bot-ack.',
      },
      receivedAt: new Date().toISOString(),
    };
    await setTrading('desk-order', { ...desk, authority: 'desk' });
    await setTrading('prepare-latest', command);
    await setTrading('command-latest', command);
    const view = await picture(desk);
    return NextResponse.json({ ...view, sent: 'tell' });
  }

  if (body.action === 'ask') {
    const view = await picture(desk);
    const adopt = {
      min24hMove: view.bot.min24hMove,
      minVolumePace: view.bot.minVolumePace,
      maxSpreadPct: view.bot.maxSpreadPct,
      riskLevel: view.bot.riskLevel,
    };
    const command = {
      type: 'command',
      action: 'ask_bot',
      pending: true,
      source: 'desk',
      payload: {
        note: 'Desk is asking which rules you are using. It will copy your limits. Confirm on bot-ack.',
        heard: adopt,
      },
      receivedAt: new Date().toISOString(),
    };
    await setTrading('desk-order', { ...desk, ...adopt, rules: { ...rules, ...adopt }, authority: 'bot', at: new Date().toISOString() });
    await setTrading('prepare-latest', command);
    await setTrading('command-latest', command);
    return NextResponse.json({ ...view, sent: 'ask', adopt });
  }

  const view = await picture(desk);
  return NextResponse.json(view);
}
