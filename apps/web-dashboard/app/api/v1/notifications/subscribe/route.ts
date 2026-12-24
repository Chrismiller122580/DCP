import { NextResponse } from 'next/server';
import { saveSubscription, vapidPublicKey, type PushSub } from '@/lib/publishNotification';
import { isAdmin } from '@/lib/desk/auth';

export async function GET() {
  const publicKey = vapidPublicKey();
  return NextResponse.json({ publicKey, ready: !!publicKey });
}

export async function POST(request: Request) {
  if (!isAdmin(request)) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  if (!vapidPublicKey()) return NextResponse.json({ ok: false, error: 'push key missing' }, { status: 503 });
  const body = await request.json().catch(() => null) as PushSub | null;
  if (!body?.endpoint || !body.keys?.p256dh || !body.keys?.auth) {
    return NextResponse.json({ error: 'subscription required' }, { status: 400 });
  }
  const count = await saveSubscription({ endpoint: body.endpoint, keys: { p256dh: body.keys.p256dh, auth: body.keys.auth } });
  return NextResponse.json({ ok: true, count });
}
