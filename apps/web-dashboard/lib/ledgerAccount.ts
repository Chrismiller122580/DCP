type FetchLike = typeof fetch;

let fetchImpl: FetchLike = fetch;

export function setLedgerFetchForTests(next: FetchLike | null) {
  fetchImpl = next || fetch;
}

export type AccountSnapshot = {
  funded: boolean;
  regularKey: string | null;
  balanceXrp: number;
  ownerCount: number;
};

export async function accountSnapshot(account: string): Promise<AccountSnapshot> {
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
    return { funded: false, regularKey: null, balanceXrp: 0, ownerCount: 0 };
  }
  return {
    funded: true,
    regularKey: typeof accountData.RegularKey === 'string' ? accountData.RegularKey : null,
    balanceXrp: Number(accountData.Balance || 0) / 1_000_000,
    ownerCount: Number(accountData.OwnerCount || 0),
  };
}

export async function accountRegularKey(account: string): Promise<{
  funded: boolean;
  regularKey: string | null;
}> {
  const snap = await accountSnapshot(account);
  return { funded: snap.funded, regularKey: snap.regularKey };
}
