import { NextResponse } from 'next/server';
import { loadDesk, publicMember, publicService, validWallet } from '@/lib/publicDesk';
import { getTrading, setTrading } from '@/lib/tradingStore';
import { createXamanPayload, getXamanPayload } from '@/lib/xaman';
import { publicRequestOrigin, xamanSigninReturnUrl } from '@/lib/xamanReturnUrl';
import {
  applyMemberSessionCookie,
  issueMemberSession,
  memberSessionConfigured,
} from '@/lib/memberSession';

export const dynamic = 'force-dynamic';

type SignInChallenge = {
  uuid: string;
  memberId: string;
  email: string;
  wallet: string;
  createdAt: string;
  expiresAt: string;
};

function challengeKey(uuid: string) {
  return `member-signin:${uuid}`;
}

function xamanCreds(desk: { xamanKey: string; xamanSecret: string }) {
  const key = desk.xamanKey || process.env.XAMAN_API_KEY || '';
  const secret = desk.xamanSecret || process.env.XAMAN_API_SECRET || '';
  return { key, secret, ready: !!(key && secret) };
}

export async function POST(request: Request) {
  if (!memberSessionConfigured()) {
    return NextResponse.json({ error: 'Member sessions are not configured on the server.' }, { status: 503 });
  }
  const body = await request.json().catch(() => ({}));
  const email = String(body.email || '').trim().toLowerCase();
  const wallet = String(body.wallet || '').trim();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return NextResponse.json({ error: 'Enter a valid email.' }, { status: 400 });
  }
  if (!validWallet(wallet)) {
    return NextResponse.json({ error: 'Enter the r-address from Xaman.' }, { status: 400 });
  }

  const desk = await loadDesk();
  const member = desk.members.find((row) => row.wallet === wallet && row.email === email);
  if (!member) {
    return NextResponse.json({ error: 'No desk for that email and wallet. Open one first.' }, { status: 404 });
  }

  const creds = xamanCreds(desk);
  if (!creds.ready) {
    return NextResponse.json({
      error: 'Xaman signing is not connected yet. Ask the operator to add the Xaman API key.',
      code: 'XAMAN_NOT_CONFIGURED',
    }, { status: 503 });
  }

  const origin = publicRequestOrigin(request);
  const returnUrl = origin ? xamanSigninReturnUrl(origin) : null;
  const created = await createXamanPayload({
    key: creds.key,
    secret: creds.secret,
    txjson: { TransactionType: 'SignIn' },
    submit: false,
    expireMinutes: 5,
    instruction: 'Sign in to your DCP trading desk. This does not move funds.',
    ...(returnUrl ? { returnUrl } : {}),
  });
  if (!created.ok) {
    return NextResponse.json({ error: created.error }, { status: 502 });
  }

  const now = Date.now();
  const challenge: SignInChallenge = {
    uuid: created.payload.uuid,
    memberId: member.id,
    email: member.email,
    wallet: member.wallet,
    createdAt: new Date(now).toISOString(),
    expiresAt: new Date(now + 10 * 60 * 1000).toISOString(),
  };
  await setTrading(challengeKey(challenge.uuid), challenge);

  return NextResponse.json({
    ok: true,
    uuid: created.payload.uuid,
    url: created.payload.url,
    qr: created.payload.qr || null,
    expiresAt: challenge.expiresAt,
  });
}

export async function GET(request: Request) {
  const uuid = new URL(request.url).searchParams.get('uuid') || '';
  if (!uuid) return NextResponse.json({ error: 'Missing sign-in request.' }, { status: 400 });

  const challenge = await getTrading(challengeKey(uuid), null) as SignInChallenge | null;
  if (!challenge || challenge.uuid !== uuid) {
    return NextResponse.json({ error: 'That sign-in request is unknown or expired.' }, { status: 404 });
  }
  if (new Date(challenge.expiresAt).getTime() <= Date.now()) {
    return NextResponse.json({ error: 'That sign-in request expired. Start again.' }, { status: 410 });
  }

  const desk = await loadDesk();
  const creds = xamanCreds(desk);
  if (!creds.ready) {
    return NextResponse.json({ error: 'Xaman signing is not connected yet.', code: 'XAMAN_NOT_CONFIGURED' }, { status: 503 });
  }

  const payload = await getXamanPayload({ key: creds.key, secret: creds.secret, uuid });
  if (!payload.ok) return NextResponse.json({ error: payload.error }, { status: 502 });
  if (payload.status.expired) {
    return NextResponse.json({ error: 'That sign-in request expired. Start again.', pending: false }, { status: 410 });
  }
  if (!payload.status.resolved) {
    return NextResponse.json({ ok: true, pending: true, signed: false });
  }
  if (!payload.status.signed || !payload.status.account) {
    return NextResponse.json({ error: 'Xaman sign-in was declined.', pending: false }, { status: 401 });
  }
  if (payload.status.account !== challenge.wallet) {
    return NextResponse.json({ error: 'That Xaman account does not match this desk.', pending: false }, { status: 403 });
  }

  const member = desk.members.find((row) => row.id === challenge.memberId);
  if (!member || member.wallet !== challenge.wallet || member.email !== challenge.email) {
    return NextResponse.json({ error: 'That desk is no longer available.' }, { status: 404 });
  }

  await setTrading(challengeKey(uuid), { ...challenge, consumedAt: new Date().toISOString() });

  const token = issueMemberSession(member);
  const response = NextResponse.json({
    ok: true,
    pending: false,
    signed: true,
    member: { ...publicMember(member), token: member.token },
    service: publicService(desk),
  });
  return applyMemberSessionCookie(response, token);
}
