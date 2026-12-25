import { TRADING_WALLET } from '@/lib/signer/rules';
import { indexTrustLines, type TrustLineIndex, type TrustLineLike } from '@/lib/currency';

const RPCS = ['https://xrplcluster.com', 'https://s1.ripple.com:51234'];

export type AccountLine = TrustLineLike & {
  currency: string;
  account: string;
  balance: string;
  limit?: string;
};

async function rpcAccountLines(url: string, account: string): Promise<AccountLine[]> {
  const lines: AccountLine[] = [];
  let marker: unknown;
  do {
    const params: Record<string, unknown> = { account, ledger_index: 'validated', limit: 400 };
    if (marker) params.marker = marker;
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ method: 'account_lines', params: [params] }),
      cache: 'no-store',
      signal: AbortSignal.timeout(20000),
    });
    if (!res.ok) throw new Error(`account_lines HTTP ${res.status}`);
    const data = await res.json();
    const page = data?.result?.lines;
    if (!Array.isArray(page)) {
      throw new Error(`account_lines missing lines: ${String(data?.result?.error || data?.error || 'unknown')}`);
    }
    lines.push(...page);
    marker = data?.result?.marker;
  } while (marker);
  return lines;
}

export async function fetchAccountLines(account: string = TRADING_WALLET): Promise<AccountLine[]> {
  let last: unknown;
  for (const url of RPCS) {
    try {
      return await rpcAccountLines(url, account);
    } catch (e) {
      last = e;
    }
  }
  throw new Error(`account_lines failed: ${String(last).slice(0, 160)}`);
}

export async function loadTrustLineIndex(account: string = TRADING_WALLET): Promise<TrustLineIndex> {
  return indexTrustLines(await fetchAccountLines(account));
}
