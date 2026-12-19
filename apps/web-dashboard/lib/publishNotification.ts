import { setVapidDetails, sendNotification } from 'web-push';
import { getTrading, setTrading } from '@/lib/tradingStore';

export type PushSub = { endpoint: string; keys: { p256dh: string; auth: string } };

function configured() {
  const pub = process.env.VAPID_PUBLIC_KEY || '';
  const priv = process.env.VAPID_PRIVATE_KEY || '';
  if (!pub || !priv) return false;
  setVapidDetails(process.env.VAPID_SUBJECT || 'mailto:chrismiller122580@gmail.com', pub, priv);
  return true;
}

export function vapidPublicKey() {
  return process.env.VAPID_PUBLIC_KEY || '';
}

export async function saveSubscription(sub: PushSub) {
  const rows = await getTrading('push-subs', []);
  const list: PushSub[] = Array.isArray(rows) ? rows : [];
  const next = [sub, ...list.filter((row) => row?.endpoint !== sub.endpoint)].slice(0, 8);
  await setTrading('push-subs', next);
  return next.length;
}

export async function publishNotification(title: string, body: string, skipEndpoint?: string) {
  const prev = await getTrading('notifications', []);
  const list = Array.isArray(prev) ? prev : [];
  const last = list[0];
  const dup = last && last.title === title && last.body === body && last.at && Date.now() - new Date(last.at).getTime() < 20000;
  if (!dup) {
    await setTrading('notifications', [{ title, body, at: new Date().toISOString() }, ...list].slice(0, 50));
  }
  if (!configured()) return { stored: !dup, pushed: 0, reason: 'push key missing' };
  const saved = await getTrading('push-subs', []);
  const rows: PushSub[] = Array.isArray(saved) ? saved : [];
  const keep: PushSub[] = [];
  let pushed = 0;
  for (const sub of rows) {
    if (!sub?.endpoint || !sub.keys?.p256dh || !sub.keys?.auth) continue;
    if (skipEndpoint && sub.endpoint === skipEndpoint) {
      keep.push(sub);
      continue;
    }
    try {
      await sendNotification(sub, JSON.stringify({ title, body, url: '/admin' }), { TTL: 120 });
      pushed += 1;
      keep.push(sub);
    } catch (err: unknown) {
      const code = (err as { statusCode?: number }).statusCode;
      if (code !== 404 && code !== 410) keep.push(sub);
    }
  }
  if (keep.length !== rows.length) await setTrading('push-subs', keep);
  return { stored: !dup, pushed };
}
