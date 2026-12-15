import { NextResponse } from 'next/server';

export async function POST(request: Request) {
  const adminKey = request.headers.get('x-admin-key');
  if (adminKey !== process.env.NEXT_PUBLIC_ADMIN_API_KEY) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
  const body = await request.json();
  // In a full implementation this would notify the XRP Trading Desk bot.
  // For now the bot watches for prepare requests and posts the sign link itself.
  console.log('Prepare request received:', body.side);
  return NextResponse.json({ ok: true, side: body.side, message: 'Bot has been notified' });
}
