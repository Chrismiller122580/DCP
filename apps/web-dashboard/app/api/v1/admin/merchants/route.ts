import { proxyNestAdmin } from '@/lib/adminApiProxy';

export const dynamic = 'force-dynamic';

export async function GET(request: Request) {
  return proxyNestAdmin(request, '/v1/admin/merchants');
}

export async function POST(request: Request) {
  return proxyNestAdmin(request, '/v1/admin/merchants');
}
