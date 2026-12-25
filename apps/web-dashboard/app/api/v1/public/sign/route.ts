import { NextResponse } from 'next/server';
import { authenticateMember } from '@/lib/memberAuth';
import { formatXrplIouValue } from '@/lib/xrplIou';

function hexMemo(text: string) {
  return Buffer.from(text, 'utf8').toString('hex').toUpperCase();
}

async function xaman(tx: object, key: string, secret: string) {
  const res = await fetch('https://xumm.app/api/v1/platform/payload', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-API-Key': key, 'X-API-Secret': secret },
    body: JSON.stringify({ txjson: tx, options: { submit: true, expire: 15 } }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data?.next?.always) {
    return { ok: false as const, error: data?.error?.message || data?.error?.reference || 'Xaman did not open a request.' };
  }
  return { ok: true as const, url: data.next.always as string, qr: data?.refs?.qr_png as string | undefined };
}

export async function POST(request: Request) {
  const body = await request.json().catch(() => ({}));
  const auth = await authenticateMember(request, { allowLegacyToken: true });
  if (!auth) return NextResponse.json({ error: 'Sign in again.' }, { status: 401 });
  const { member, desk } = auth;

  const spend = Number(body.xrp);
  if (!(spend >= 1) || spend > 5000) return NextResponse.json({ error: 'Enter a trade from 1 to 5,000 XRP.' }, { status: 400 });
  const fee = Math.round(spend * (desk.feePct / 100) * 1_000_000) / 1_000_000;
  const feeTx = {
    TransactionType: 'Payment',
    Account: member.wallet,
    Destination: desk.feeWallet,
    Amount: String(Math.max(1, Math.round(fee * 1_000_000))),
    Memos: [{ Memo: { MemoData: hexMemo('DCP service fee') } }],
  };

  const currency = String(body.currency || '').trim();
  const issuer = String(body.issuer || '').trim();
  const tokens = formatXrplIouValue(String(body.tokens || '').trim(), { roundDown: true });
  const tradeTx = currency && issuer && Number(tokens) > 0
    ? {
        TransactionType: 'OfferCreate',
        Account: member.wallet,
        TakerPays: { currency, issuer, value: tokens },
        TakerGets: String(Math.round(spend * 1_000_000)),
        Flags: 131072,
      }
    : null;

  if (!desk.xamanKey || !desk.xamanSecret) {
    return NextResponse.json({
      ok: false,
      code: 'XAMAN_NOT_CONFIGURED',
      fee,
      feeWallet: desk.feeWallet,
      error: 'Xaman signing is not connected yet. Add the Xaman API key on the Members page.',
    }, { status: 503 });
  }

  const which = body.step === 'trade' ? 'trade' : 'fee';
  const tx = which === 'trade' ? tradeTx : feeTx;
  if (!tx) return NextResponse.json({ error: 'Choose a token before signing the buy.' }, { status: 400 });
  const opened = await xaman(tx, desk.xamanKey, desk.xamanSecret);
  if (!opened.ok) return NextResponse.json({ ok: false, error: opened.error, fee, feeWallet: desk.feeWallet }, { status: 502 });
  return NextResponse.json({ ok: true, step: which, url: opened.url, qr: opened.qr, fee, feeWallet: desk.feeWallet, spend });
}
