import { NextResponse } from 'next/server';

// Xaman will POST here when a payload is signed, rejected, or expires.
// Configure this URL in the Xaman developer console:
// https://directconnectpay.com/api/v1/trading/xaman-webhook

export async function POST(request: Request) {
  try {
    const body = await request.json();
    console.log('Xaman webhook received:', JSON.stringify(body, null, 2));

    // Forward key info to the bot / update panel state as needed
    // body typically contains: meta, payloadResponse, userToken, etc.

    return NextResponse.json({ received: true });
  } catch (e) {
    return NextResponse.json({ error: 'Invalid payload' }, { status: 400 });
  }
}
