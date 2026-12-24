import { NextResponse } from 'next/server';
import { loadDesk, publicMember, publicService, saveDesk, validWallet, type Member } from '@/lib/publicDesk';
import { isAdmin } from '@/lib/desk/auth';
import { randomCode, randomMemberId, randomToken } from '@/lib/ids';
import { authenticateMember } from '@/lib/memberAuth';

export async function POST(request: Request) {
  const body = await request.json().catch(() => ({}));
  const name = String(body.name || '').trim().slice(0, 60);
  const email = String(body.email || '').trim().toLowerCase();
  const wallet = String(body.wallet || '').trim();
  const referredBy = String(body.referredBy || '').trim().toUpperCase();
  const loggingIn = body.login === true;
  if (!loggingIn && name.length < 2) return NextResponse.json({ error: 'Enter your name.' }, { status: 400 });
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return NextResponse.json({ error: 'Enter a valid email.' }, { status: 400 });
  if (!validWallet(wallet)) return NextResponse.json({ error: 'Enter the r-address from Xaman.' }, { status: 400 });

  const desk = await loadDesk();
  if (loggingIn) {
    const existing = desk.members.find((m) => m.wallet === wallet && m.email === email);
    if (!existing) return NextResponse.json({ error: 'No desk for that email and wallet. Open one first.' }, { status: 404 });
    return NextResponse.json({
      error: 'Sign in with Xaman to prove you own this wallet.',
      code: 'SIGNIN_REQUIRED',
    }, { status: 401 });
  }

  const known = new Set([desk.adminCode.toUpperCase(), ...desk.members.map((m) => m.code.toUpperCase())]);
  const existing = desk.members.find((m) => m.wallet === wallet || m.email === email);
  if (existing) {
    if (existing.wallet !== wallet || existing.email !== email) {
      return NextResponse.json({ error: 'That email or wallet is already registered.' }, { status: 409 });
    }
    return NextResponse.json({
      error: 'This desk already exists. Sign in with Xaman to open it again.',
      code: 'SIGNIN_REQUIRED',
    }, { status: 401 });
  }
  if (referredBy && !known.has(referredBy)) {
    return NextResponse.json({ error: 'That referral code is not valid.' }, { status: 400 });
  }
  let own = randomCode();
  const used = new Set(desk.members.map((m) => m.code));
  while (used.has(own) || own === desk.adminCode) own = randomCode();
  const member: Member = {
    id: randomMemberId(),
    name,
    email,
    wallet,
    code: own,
    referredBy: referredBy || null,
    token: randomToken(),
    createdAt: new Date().toISOString(),
  };
  desk.members.unshift(member);
  await saveDesk(desk);
  return NextResponse.json({ member: { ...publicMember(member), token: member.token }, service: publicService(desk), returning: false });
}

export async function GET(request: Request) {
  const desk = await loadDesk();
  if (isAdmin(request)) {
    return NextResponse.json({ ...publicService(desk), xamanKeySet: !!desk.xamanKey, members: desk.members.map(publicMember) });
  }
  const auth = await authenticateMember(request, { allowLegacyToken: true });
  if (!auth) return NextResponse.json({ error: 'Sign in again.' }, { status: 401 });
  return NextResponse.json({ member: { ...publicMember(auth.member), token: auth.member.token }, service: publicService(desk) });
}
