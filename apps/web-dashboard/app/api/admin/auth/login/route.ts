import { NextResponse } from 'next/server';

export async function POST(request: Request) {
  try {
    const body = await request.json();
    const { email, password } = body;

    // Temporary credentials — change after first login
    if (
      email === 'Cortlandblackstone@gmail.com' &&
      password === '1234567'
    ) {
      return NextResponse.json({
        success: true,
        token: 'temp-admin-token',
        message: 'Logged in. Change this password after first login.',
      });
    }

    return NextResponse.json(
      { error: 'Invalid credentials' },
      { status: 401 }
    );
  } catch {
    return NextResponse.json(
      { error: 'Invalid request' },
      { status: 400 }
    );
  }
}
