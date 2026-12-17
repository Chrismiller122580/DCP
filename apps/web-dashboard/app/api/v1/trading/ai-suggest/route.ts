import { NextResponse } from 'next/server';

export async function POST(request: Request) {
  const auth = request.headers.get('authorization');
  if (auth !== 'Bearer temp-admin-token') return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  const key = process.env.DCP_XAI_API_KEY;
  if (!key) return NextResponse.json({ error: 'DCP_XAI_API_KEY not set' }, { status: 500 });

  const body = await request.json().catch(() => ({}));
  const prompt = `You are a trading assistant for an XRPL desk. Current state: mode=${body.mode || 'auto'}, risk=${body.riskLevel || 3}, interval=${body.intervalMin || 30}m, balance=${body.balance || 'unknown'} XRP. Recent scan reasons: ${JSON.stringify(body.reasons || []).slice(0, 500)}. Suggest one action: keep current settings, or change mode/risk/interval. Reply with JSON only: {"mode":"auto|exits|paused","riskLevel":1-5,"intervalMin":15|30|60|240,"reason":"short reason"}`;

  try {
    const res = await fetch('https://api.x.ai/v1/chat/completions', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + key },
      body: JSON.stringify({
        model: 'grok-3',
        messages: [{ role: 'user', content: prompt }],
        temperature: 0.3,
      }),
    });
    const data = await res.json();
    const text = data.choices?.[0]?.message?.content || '';
    const match = text.match(/\{[\s\S]*\}/);
    const suggestion = match ? JSON.parse(match[0]) : { reason: text.slice(0, 200) };
    return NextResponse.json({ ok: true, suggestion });
  } catch (e: any) {
    return NextResponse.json({ error: e.message || 'AI call failed' }, { status: 500 });
  }
}
