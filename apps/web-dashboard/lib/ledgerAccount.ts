type FetchLike = typeof fetch;

let fetchImpl: FetchLike = fetch;

export function setLedgerFetchForTests(next: FetchLike | null) {
  fetchImpl = next || fetch;
}

export async function accountRegularKey(account: string): Promise<{
  funded: boolean;
  regularKey: string | null;
}> {
  const res = await fetchImpl('https://xrplcluster.com', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      method: 'account_info',
      params: [{ account, ledger_index: 'validated' }],
    }),
  });
  const data = await res.json().catch(() => ({}));
  const accountData = data?.result?.account_data;
  if (!accountData) {
    return { funded: false, regularKey: null };
  }
  return {
    funded: true,
    regularKey: typeof accountData.RegularKey === 'string' ? accountData.RegularKey : null,
  };
}
