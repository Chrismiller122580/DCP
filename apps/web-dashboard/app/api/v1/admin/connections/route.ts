import { NextResponse } from 'next/server';
import { isAdmin } from '@/lib/desk/auth';

export async function GET(request: Request) {
  if (!isAdmin(request)) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  const checks = [
    { name: 'Neon Database', key: 'DATABASE_URL', connected: !!process.env.DATABASE_URL },
    { name: 'xAI API', key: 'DCP_XAI_API_KEY', connected: !!process.env.DCP_XAI_API_KEY },
    { name: 'Admin API Key', key: 'ADMIN_API_KEY', connected: !!process.env.ADMIN_API_KEY },
    { name: 'Admin session secret', key: 'ADMIN_SESSION_SECRET', connected: !!(process.env.ADMIN_SESSION_SECRET || process.env.ADMIN_API_KEY) },
    { name: 'Vercel', key: 'VERCEL', connected: !!process.env.VERCEL },
    { name: 'GitHub', key: 'GITHUB', connected: true },
  ];

  return NextResponse.json({ connections: checks, checkedAt: new Date().toISOString() });
}
