import { getTrading } from '@/lib/tradingStore';
import { isAdmin } from '@/lib/desk/auth';

export const dynamic = 'force-dynamic';
export const maxDuration = 25;

export async function GET(request: Request) {
  if (!isAdmin(request)) return new Response('Unauthorized', { status: 401 });
  const encoder = new TextEncoder();
  let last = '';
  const stream = new ReadableStream({
    async start(controller) {
      const send = (event: string, data: unknown) => {
        controller.enqueue(encoder.encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`));
      };
      try {
        for (let i = 0; i < 20; i++) {
          const status = await getTrading('status', null);
          const reasons = await getTrading('scan-reasons', []);
          const positions = await getTrading('positions', []);
          const stamp = JSON.stringify({
            as: status?.as_of,
            note: status?.note,
            action: status?.last_panel_action?.time,
            reasons,
            positions,
          });
          if (stamp !== last) {
            last = stamp;
            send('book', { status, reasons, positions });
          } else {
            send('ping', { t: Date.now() });
          }
          await new Promise((resolve) => setTimeout(resolve, 1000));
        }
        send('end', { ok: true });
      } catch {
        send('end', { ok: false });
      } finally {
        try { controller.close(); } catch {}
      }
    },
  });
  return new Response(stream, {
    headers: {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
    },
  });
}
