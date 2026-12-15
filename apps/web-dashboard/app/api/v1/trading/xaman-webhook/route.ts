import { NextResponse } from 'next/server';

// In-memory for now; move to DB or bot vault in production
let userToken: string | null = null;

export async function POST(request: Request) {
  try {
    const body = await request.json();
    console.log('Xaman webhook:', JSON.stringify(body, null, 2));

    // Xaman sends userToken.user_token after first signed payload
    const token = body?.userToken?.user_token || body?.payloadResponse?.application?.issued_user_token;
    if (token) {
      userToken = token;
      console.log('Stored Xaman user_token for push');
    }

    return NextResponse.json({ received: true, hasToken: !!userToken });
  } catch {
    return NextResponse.json({ error: 'Invalid' }, { status: 400 });
  }
}

export async function GET() {
  return NextResponse.json({ hasToken: !!userToken });
}
