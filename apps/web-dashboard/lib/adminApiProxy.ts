import { NextResponse } from 'next/server';
import { getServerApiBase } from '@/lib/api-config';
import { isAdmin } from '@/lib/desk/auth';

export async function proxyNestAdmin(request: Request, nestPath: string): Promise<Response> {
  if (!isAdmin(request)) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  const key = process.env.ADMIN_API_KEY || '';
  if (!key) return NextResponse.json({ error: 'Admin API key is not configured' }, { status: 503 });

  const search = new URL(request.url).search;
  const target = getServerApiBase() + nestPath + search;
  const headers: Record<string, string> = { 'x-admin-key': key };
  const contentType = request.headers.get('content-type');
  if (contentType) headers['content-type'] = contentType;

  const init: RequestInit = { method: request.method, headers };
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    init.body = await request.text();
  }

  try {
    const upstream = await fetch(target, init);
    const body = await upstream.text();
    return new NextResponse(body, {
      status: upstream.status,
      headers: { 'content-type': upstream.headers.get('content-type') || 'application/json' },
    });
  } catch {
    return NextResponse.json({ error: 'Admin API is unavailable' }, { status: 502 });
  }
}
