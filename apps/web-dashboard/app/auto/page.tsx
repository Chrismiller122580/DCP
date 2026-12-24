'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { SiteFooter } from '@/components/site-footer';
import { SiteHeader } from '@/components/site-header';

type AutoView = {
  wallet: string;
  signer: { address: string | null; publicKey: string | null; provisioned: boolean };
  config: {
    enabled: boolean;
    mode: string;
    minTradeXrp: number;
    maxTradeXrp: number;
    regularKey: string | null;
    regularKeyVerifiedAt: string | null;
    feeModel: string;
    feeBalanceXrp: number;
    feePct: number;
  };
};

export default function AutoTradePage() {
  const router = useRouter();
  const [view, setView] = useState<AutoView | null>(null);
  const [error, setError] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [minTradeXrp, setMinTradeXrp] = useState('25');
  const [maxTradeXrp, setMaxTradeXrp] = useState('400');

  async function refresh() {
    const res = await fetch('/api/v1/public/auto', { credentials: 'include' });
    if (res.status === 401) {
      router.replace('/login');
      return;
    }
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Could not load auto trade.');
    setView(data);
    setMinTradeXrp(String(data.config.minTradeXrp));
    setMaxTradeXrp(String(data.config.maxTradeXrp));
  }

  useEffect(() => {
    refresh().catch((err) => setError(err instanceof Error ? err.message : 'Could not load auto trade.'));
  }, []);

  async function post(path: string, body?: object) {
    setBusy(true);
    setError('');
    setNote('');
    try {
      const res = await fetch(path, {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body || {}),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Request failed.');
      if (data.url) window.open(data.url, '_blank', 'noopener,noreferrer');
      await refresh();
      return data;
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Request failed.');
      return null;
    } finally {
      setBusy(false);
    }
  }

  async function signOut() {
    await fetch('/api/v1/public/auth/logout', { method: 'POST', credentials: 'include' });
    localStorage.removeItem('dcp-member');
    router.replace('/login');
  }

  return (
    <div className="min-h-screen text-white flex flex-col">
      <SiteHeader />
      <main className="flex-1 max-w-3xl mx-auto px-4 py-10 w-full">
        <span className="dcp-badge">Member auto trade</span>
        <h1 className="text-3xl md:text-5xl font-semibold mt-4 leading-tight">Auto trade on your wallet</h1>
        <p className="text-zinc-300 mt-4 text-lg">
          You keep the master key. DCP can only trade after you authorize a RegularKey in Xaman.
          This phase stays in shadow mode and never submits live member trades.
        </p>

        {error ? <div className="dcp-error px-4 py-3 text-sm mt-6">{error}</div> : null}
        {note ? <div className="text-sm text-cyan-200 mt-4">{note}</div> : null}

        {view ? (
          <section className="card p-5 mt-8 space-y-5">
            <div className="flex justify-between gap-3">
              <div>
                <div className="text-sm text-zinc-400">Wallet</div>
                <div className="mono text-sm break-all">{view.wallet}</div>
              </div>
              <button type="button" onClick={signOut} className="text-sm text-dcp-teal">Sign out</button>
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <div className="rounded-xl bg-zinc-900 p-3">
                <div className="text-xs text-zinc-400">Mode</div>
                <div className="text-xl font-semibold">{view.config.mode}</div>
              </div>
              <div className="rounded-xl bg-zinc-900 p-3">
                <div className="text-xs text-zinc-400">Auto trade</div>
                <div className="text-xl font-semibold">{view.config.enabled ? 'On' : 'Off'}</div>
              </div>
            </div>

            <div>
              <div className="text-sm text-zinc-400">RegularKey signer</div>
              <div className="mono text-sm break-all mt-1">{view.signer.address || 'Not provisioned yet'}</div>
              <div className="text-xs text-zinc-500 mt-1">
                {view.config.regularKeyVerifiedAt
                  ? 'Verified on ledger at ' + view.config.regularKeyVerifiedAt
                  : 'Not verified on ledger yet'}
              </div>
            </div>

            <div className="flex flex-wrap gap-2">
              <button type="button" className="btn btn-primary" disabled={busy} onClick={() => post('/api/v1/public/auto/signer')}>
                Provision signer
              </button>
              <button type="button" className="btn btn-secondary" disabled={busy || !view.signer.provisioned} onClick={() => post('/api/v1/public/auto/regular-key', { action: 'set' })}>
                Approve in Xaman
              </button>
              <button type="button" className="btn btn-secondary" disabled={busy || !view.signer.provisioned} onClick={() => post('/api/v1/public/auto/verify')}>
                Verify on ledger
              </button>
              <button type="button" className="btn btn-secondary" disabled={busy} onClick={() => post('/api/v1/public/auto/revoke')}>
                Revoke RegularKey
              </button>
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <label className="block text-sm text-zinc-400">Min trade XRP
                <input className="input w-full mt-1" value={minTradeXrp} onChange={(e) => setMinTradeXrp(e.target.value)} />
              </label>
              <label className="block text-sm text-zinc-400">Max trade XRP
                <input className="input w-full mt-1" value={maxTradeXrp} onChange={(e) => setMaxTradeXrp(e.target.value)} />
              </label>
            </div>

            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                className="btn btn-secondary"
                disabled={busy}
                onClick={() => post('/api/v1/public/auto', { minTradeXrp: Number(minTradeXrp), maxTradeXrp: Number(maxTradeXrp) })}
              >
                Save limits
              </button>
              <button
                type="button"
                className="btn btn-primary"
                disabled={busy}
                onClick={() => post('/api/v1/public/auto', { enabled: !view.config.enabled })}
              >
                {view.config.enabled ? 'Turn auto trade off' : 'Turn auto trade on'}
              </button>
            </div>

            <p className="text-xs text-zinc-500">
              Fee model {view.config.feeModel} · prepaid balance {view.config.feeBalanceXrp} XRP · shadow fee {view.config.feePct}%.
              Manual Xaman trades stay on the <Link href="/trade" className="text-dcp-teal">trade desk</Link>.
            </p>
          </section>
        ) : (
          <p className="text-zinc-400 mt-8">Loading your auto-trade desk…</p>
        )}
      </main>
      <SiteFooter />
    </div>
  );
}
