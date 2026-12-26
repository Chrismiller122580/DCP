import { proxyNestAdmin } from '@/lib/adminApiProxy';

export const dynamic = 'force-dynamic';

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return proxyNestAdmin(request, '/v1/admin/merchants/' + encodeURIComponent(id) + '/rotate-key');
}
