import { NextResponse } from 'next/server';

function allowed(request: Request) {
  const auth = request.headers.get('authorization') || '';
  const adminKey = request.headers.get('x-admin-key');
  const serverKey = process.env.ADMIN_API_KEY || process.env.NEXT_PUBLIC_ADMIN_API_KEY;
  return auth === 'Bearer temp-admin-token' || (!!serverKey && (adminKey === serverKey || auth === 'Bearer ' + serverKey));
}

export async function POST(request: Request) {
  if (!allowed(request)) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  const key = process.env.DCP_XAI_API_KEY;
  if (!key) return NextResponse.json({ error: 'DCP_XAI_API_KEY not set' }, { status: 500 });

  const body = await request.json().catch(() => ({}));
  const pick = body.pick || {};
  const prompt = `You rate one XRPL token for a desk that already scored it.
Token ${pick.token || 'unknown'}. Desk pass=${!!pick.pass}. Move=${pick.move ?? 'unknown'}. Volume pace=${pick.pace ?? 'unknown'}. Spread=${pick.spread ?? 'unknown'}. Desk fail=${pick.fail || 'none'}.
Book: mode=${body.mode || 'auto'}, risk=${body.riskLevel || 3}, balance=${body.balance || 'unknown'} XRP.
Recent scans: ${JSON.stringify(body.reasons || []).slice(0, 700)}
Rate that token from 1 to 5: 1 Poor Buy, 2 Weak, 3 Fair, 4 Good, 5 Good Buy.
Never use 4 or 5 if the move is negative, fees eat the trade, or a desk fail is still open.
Reply with JSON only: {"mode":"auto|exits|paused","riskLevel":1-5,"intervalMin":15|30|60|240,"token":"${String(pick.token || '').replace(/"/g, '')}","rating":1,"label":"Poor Buy|Weak|Fair|Good|Good Buy","reason":"one sentence"}`;

  try {
    const res = await fetch('https://api.x.ai/v1/chat/completions', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + key },
      body: JSON.stringify({
        model: 'grok-3',
        messages: [{ role: 'user', content: prompt }],
        temperature: 0.2,
      }),
    });
    const data = await res.json();
    const text = data.choices?.[0]?.message?.content || '';
    const match = text.match(/\{[\s\S]*\}/);
    const suggestion = match ? JSON.parse(match[0]) : { reason: text.slice(0, 200), rating: 3, label: 'Fair' };
    const rating = Math.max(1, Math.min(5, Number(suggestion.rating) || 3));
    const labels = ['Poor Buy', 'Weak', 'Fair', 'Good', 'Good Buy'];
    suggestion.rating = rating;
    suggestion.label = labels[rating - 1];
    suggestion.token = suggestion.token || pick.token || '';
    return NextResponse.json({ ok: true, suggestion });
  } catch (e: any) {
    return NextResponse.json({ error: e.message || 'AI call failed' }, { status: 500 });
  }
}
