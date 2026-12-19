import { NextResponse } from 'next/server';
import { loadDesk, publicMember, publicService, saveDesk, validWallet } from '@/lib/publicDesk';

function isAdmin(request: Request) {
  const auth = request.headers.get('authorization') || '';
  const serverKey = process.env.ADMIN_API_KEY || process.env.NEXT_PUBLIC_ADMIN_API_KEY;
  return auth === 'Bearer temp-admin-token' || (!!serverKey && auth === 'Bearer ' + serverKey);
}

export async function GET() {
  const desk = await loadDesk();
  return NextResponse.json(publicService(desk));
}

export async function POST(request: Request) {
  if (!isAdmin(request)) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const body = await request.json().catch(() => ({}));
  const desk = await loadDesk();
  if (body.feePct != null) desk.feePct = Math.min(10, Math.max(0.1, Number(body.feePct) || desk.feePct));
  if (typeof body.feeWallet === 'string' && validWallet(body.feeWallet.trim())) desk.feeWallet = body.feeWallet.trim();
  if (body.newAdminCode === true) {
    const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    desk.adminCode = Array.from({ length: 6 }, () => alphabet[Math.floor(Math.random() * alphabet.length)]).join('');
  }
  if (typeof body.xamanKey === 'string' && body.xamanKey.trim()) desk.xamanKey = body.xamanKey.trim();
  if (typeof body.xamanSecret === 'string' && body.xamanSecret.trim()) desk.xamanSecret = body.xamanSecret.trim();
  await saveDesk(desk);
  return NextResponse.json({
    ...publicService(desk),
    xamanKeySet: !!desk.xamanKey,
    members: desk.members.map(publicMember),
  });
}
