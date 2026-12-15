import { NextResponse } from 'next/server';

// Prepare endpoint: panel calls this, bot is expected to POST the resulting sign link to /latest-sign
// and refresh positions/transactions/status/scan-reasons.

export async function POST(request: Request) {
  const body = await request.json().catch(() => ({}));
  console.log('Prepare request:', body);

  // In a full implementation this would call the bot webhook or queue.
  // For now we acknowledge and rely on the bot's existing automation to post the link.
  return NextResponse.json({
    ok: true,
    message: 'Prepare request received. Bot will post sign link and refresh data.',
    received: body,
  });
}
