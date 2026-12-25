import { NextResponse } from 'next/server';
import { isAdmin } from '@/lib/desk/auth';
import { decodeCurrency } from '@/lib/currency';
import { fetchAccountLines } from '@/lib/trustLines';

export const dynamic = 'force-dynamic';

export async function GET(request: Request) {
  if (!isAdmin(request)) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  try {
    const lines = (await fetchAccountLines()).map((l) => ({
      token: decodeCurrency(String(l.currency || '')),
      amount: l.balance,
      issuer: l.account,
      currency: l.currency,
    }));
    return NextResponse.json(lines);
  } catch {
    return NextResponse.json([]);
  }
}
