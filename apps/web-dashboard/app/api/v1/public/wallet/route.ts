import { NextResponse } from 'next/server';
import { TRADING_WALLET } from '@/lib/signer/rules';
import { validWallet } from '@/lib/publicDesk';

function decodeCurrency(value: string) {
  if (!value || value.length <= 3) return value;
  try { return Buffer.from(value, 'hex').toString('utf8').replace(/\0/g, '').trim() || value; } catch { return value; }
}

async function rpc(method: string, params: object) {
  const res = await fetch('https://xrplcluster.com', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ method, params: [params] }),
  });
  return res.json();
}

export async function GET(request: Request) {
  const account = new URL(request.url).searchParams.get('account') || '';
  if (!validWallet(account)) return NextResponse.json({ error: 'Enter a valid r-address.' }, { status: 400 });
  const [info, lines, book] = await Promise.all([
    rpc('account_info', { account, ledger_index: 'validated' }),
    rpc('account_lines', { account, ledger_index: 'validated' }),
    rpc('account_lines', { account: TRADING_WALLET, ledger_index: 'validated' }),
  ]);
  const drops = Number(info?.result?.account_data?.Balance || 0);
  const holdings = (lines?.result?.lines || []).map((line: { currency: string; account: string; balance: string }) => ({
    token: decodeCurrency(line.currency),
    currency: line.currency,
    issuer: line.account,
    balance: line.balance,
  })).filter((row: { balance: string }) => Math.abs(Number(row.balance)) > 0);
  const traded = (book?.result?.lines || []).map((line: { currency: string; account: string }) => ({
    token: decodeCurrency(line.currency),
    currency: line.currency,
    issuer: line.account,
  }));
  return NextResponse.json({
    account,
    xrp: drops / 1_000_000,
    funded: !!info?.result?.account_data,
    holdings,
    traded,
  });
}
