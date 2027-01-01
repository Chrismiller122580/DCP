'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { SiteFooter } from '@/components/site-footer';
import { SiteHeader } from '@/components/site-header';
import { browserLocalStorage, browserSessionStorage } from '@/lib/browserMemberStorage';
import { logoutMemberSession, signOutMemberSession } from '@/lib/memberClientSession';
import {
  clearPersistedRegularKeyQr,
  loadPersistedRegularKeyQr,
  needsRegularKeyOnboarding,
  persistRegularKeyQr,
  REGULAR_KEY_POLL_INTERVAL_MS,
  regularKeyOnboardingFallbackNote,
  regularKeyUuidFromSearch,
  XRPL_SERVICES_TOOLS_URL,
  type RegularKeyQrPayload,
} from '@/lib/memberRegularKeyOnboarding';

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
  const [topupXrp, setTopupXrp] = useState('10');
  const [topupUuid, setTopupUuid] = useState<string | null>(null);
  const [xamanSign, setXamanSign] = useState<{ url: string; qr: string | null; label: string } | null>(null);
  const [regularKeyQr, setRegularKeyQr] = useState<RegularKeyQrPayload | null>(null);
  const [qrExpired, setQrExpired] = useState(false);
  const [copiedKey, setCopiedKey] = useState(false);
  const [onboardingStarted, setOnboardingStarted] = useState(false);

  async function refresh() {
    const res = await fetch('/api/v1/public/auto', { credentials: 'include' });
    if (res.status === 401) {
      router.replace('/login');
      return null;
    }
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Could not load auto trade.');
    setView(data);
    setMinTradeXrp(String(data.config.minTradeXrp));
    setMaxTradeXrp(String(data.config.maxTradeXrp));
    return data as AutoView;
  }

  useEffect(() => {
    refresh().catch((err) => setError(err instanceof Error ? err.message : 'Could not load auto trade.'));
  }, []);

  async function post(path: string, body?: object, signLabel?: string) {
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
      if (typeof data.url === 'string' && data.url) {
        setXamanSign({
          url: data.url,
          qr: typeof data.qr === 'string' && data.qr ? data.qr : null,
          label: signLabel || 'Approve this request in Xaman',
        });
      }
      await refresh();
      return data;
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Request failed.');
      return null;
    } finally {
      setBusy(false);
    }
  }

  async function startRegularKeyQr(forceRefresh = false) {
    setBusy(true);
    setError('');
    setNote('');
    setQrExpired(false);
    try {
      if (!forceRefresh) {
        const stored = loadPersistedRegularKeyQr(browserSessionStorage());
        const returnedUuid = typeof window !== 'undefined' ? regularKeyUuidFromSearch(window.location.search) : null;
        if (stored && (!returnedUuid || stored.uuid === returnedUuid)) {
          setRegularKeyQr(stored);
          return stored;
        }
        if (returnedUuid) {
          const poll = await fetch('/api/v1/public/auto/regular-key?uuid=' + encodeURIComponent(returnedUuid), {
            credentials: 'include',
          });
          const pollData = await poll.json().catch(() => ({}));
          if (poll.ok && pollData.regularKey) {
            const restored: RegularKeyQrPayload = {
              uuid: returnedUuid,
              url: stored?.url || ('https://xumm.app/sign/' + returnedUuid),
              qr: stored?.qr || null,
              regularKey: String(pollData.regularKey),
              createdAt: stored?.createdAt || new Date().toISOString(),
            };
            persistRegularKeyQr(browserSessionStorage(), restored);
            setRegularKeyQr(restored);
            if (pollData.verified) {
              clearPersistedRegularKeyQr(browserSessionStorage());
              setRegularKeyQr(null);
              await refresh();
            }
            return restored;
          }
        }
      }
      const res = await fetch('/api/v1/public/auto/regular-key', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'set' }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        await refresh().catch(() => null);
        throw new Error(data.error || 'Could not create the RegularKey QR.');
      }
      if (typeof data.url !== 'string' || !data.url || typeof data.uuid !== 'string' || !data.uuid) {
        throw new Error('Xaman did not return a RegularKey QR.');
      }
      const payload: RegularKeyQrPayload = {
        uuid: data.uuid,
        url: data.url,
        qr: typeof data.qr === 'string' && data.qr ? data.qr : null,
        regularKey: typeof data.regularKey === 'string' ? data.regularKey : '',
        createdAt: new Date().toISOString(),
      };
      persistRegularKeyQr(browserSessionStorage(), payload);
      setRegularKeyQr(payload);
      await refresh();
      return payload;
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not create the RegularKey QR.');
      return null;
    } finally {
      setBusy(false);
    }
  }

  async function verifyRegularKey(silent = false) {
    if (!silent) {
      setBusy(true);
      setError('');
      setNote('');
    }
    try {
      const res = await fetch('/api/v1/public/auto/verify', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: '{}',
      });
      const data = await res.json().catch(() => ({}));
      if (res.status === 401) {
        router.replace('/login');
        return false;
      }
      if (!res.ok) {
        if (!silent) setError(data.error || 'RegularKey is not on the ledger yet.');
        return false;
      }
      clearPersistedRegularKeyQr(browserSessionStorage());
      setRegularKeyQr(null);
      setQrExpired(false);
      setXamanSign(null);
      setNote('RegularKey verified on ledger. Desk controls are ready. Auto trade stays in shadow until you switch to live.');
      await refresh();
      return true;
    } catch (err) {
      if (!silent) setError(err instanceof Error ? err.message : 'Could not verify RegularKey.');
      return false;
    } finally {
      if (!silent) setBusy(false);
    }
  }

  useEffect(() => {
    if (!view || onboardingStarted) return;
    if (!needsRegularKeyOnboarding(view.config)) {
      clearPersistedRegularKeyQr(browserSessionStorage());
      setRegularKeyQr(null);
      return;
    }
    setOnboardingStarted(true);
    startRegularKeyQr(false).catch(() => {});
  }, [view, onboardingStarted]);

  useEffect(() => {
    if (!view || !needsRegularKeyOnboarding(view.config) || !regularKeyQr?.uuid || qrExpired) return;
    let cancelled = false;

    async function poll() {
      try {
        const res = await fetch('/api/v1/public/auto/regular-key?uuid=' + encodeURIComponent(regularKeyQr!.uuid), {
          credentials: 'include',
        });
        const data = await res.json().catch(() => ({}));
        if (cancelled) return;
        if (res.status === 401) {
          router.replace('/login');
          return;
        }
        if (res.status === 410 || data.expired) {
          setQrExpired(true);
          setNote('This RegularKey QR expired. Refresh it and scan the new code in Xaman.');
          return;
        }
        if (data.verified) {
          clearPersistedRegularKeyQr(browserSessionStorage());
          setRegularKeyQr(null);
          setNote('RegularKey verified on ledger. Desk controls are ready. Auto trade stays in shadow until you switch to live.');
          await refresh();
          return;
        }
        if (data.signed) {
          await verifyRegularKey(true);
        }
      } catch {
        // Keep polling through transient network errors.
      }
    }

    const timer = window.setInterval(() => {
      poll().catch(() => {});
    }, REGULAR_KEY_POLL_INTERVAL_MS);
    poll().catch(() => {});
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [view, regularKeyQr, qrExpired, router]);

  async function copyRegularKey(address: string) {
    try {
      await navigator.clipboard.writeText(address);
      setCopiedKey(true);
      window.setTimeout(() => setCopiedKey(false), 1500);
    } catch {
      setError('Could not copy the RegularKey address.');
    }
  }

  async function signOut() {
    clearPersistedRegularKeyQr(browserSessionStorage());
    await signOutMemberSession({
      logout: logoutMemberSession,
      localStorage: browserLocalStorage(),
      sessionStorage: browserSessionStorage(),
    });
    router.replace('/login');
  }

  const onboarding = view ? needsRegularKeyOnboarding(view.config) : false;
  const regularKeyAddress = regularKeyQr?.regularKey || view?.signer.address || view?.config.regularKey || '';

  return (
    <div className="min-h-screen text-white flex flex-col">
      <SiteHeader />
      <main className="flex-1 max-w-3xl mx-auto px-4 py-10 w-full">
        <span className="dcp-badge">Member auto trade</span>
        <h1 className="text-3xl md:text-5xl font-semibold mt-4 leading-tight">Auto trade on your wallet</h1>
        <p className="text-zinc-300 mt-4 text-lg">
          You keep the master key. DCP can only trade after you authorize a RegularKey in Xaman.
          New desks stay in shadow mode until you verify that key and switch to live.
        </p>

        {error ? <div className="dcp-error px-4 py-3 text-sm mt-6">{error}</div> : null}
        {note ? <div className="text-sm text-cyan-200 mt-4">{note}</div> : null}

        {view && onboarding ? (
          <section className="card p-5 mt-8 space-y-4">
            <div className="flex justify-between gap-3 items-start">
              <div>
                <div className="text-xs tracking-widest text-cyan-300">SET REGULARKEY</div>
                <h2 className="text-2xl font-semibold mt-1">Scan this QR in Xaman</h2>
              </div>
              <button type="button" onClick={signOut} className="text-sm text-dcp-teal whitespace-nowrap">Sign out</button>
            </div>
            <p className="text-sm text-zinc-300">
              One click creates a fresh Xaman SetRegularKey request for this desk. Scan the QR inside Xaman.
              DCP never asks for your seed or private key.
            </p>
            <div className="rounded-xl bg-zinc-900 p-3">
              <div className="text-xs text-zinc-400">Wallet</div>
              <div className="mono text-sm break-all mt-1">{view.wallet}</div>
            </div>
            {regularKeyAddress ? (
              <div className="rounded-xl bg-zinc-900 p-3 space-y-2">
                <div className="text-xs text-zinc-400">RegularKey address</div>
                <div className="mono text-sm break-all">{regularKeyAddress}</div>
                <button type="button" className="text-sm text-dcp-teal" onClick={() => copyRegularKey(regularKeyAddress)}>
                  {copiedKey ? 'Copied' : 'Copy RegularKey'}
                </button>
              </div>
            ) : null}

            {!regularKeyQr ? (
              <div className="flex flex-wrap gap-2">
                <button type="button" className="btn btn-primary" disabled={busy} onClick={() => startRegularKeyQr(true)}>
                  {busy ? 'Preparing QR…' : 'Set RegularKey QR'}
                </button>
                <button type="button" className="btn btn-secondary" disabled={busy || !regularKeyAddress} onClick={() => verifyRegularKey(false)}>
                  Verify RegularKey
                </button>
              </div>
            ) : (
              <div className="space-y-3">
                {regularKeyQr.qr && !qrExpired ? (
                  <img
                    src={regularKeyQr.qr}
                    alt="Xaman SetRegularKey QR"
                    className="mx-auto rounded-lg bg-white p-2"
                    width={220}
                    height={220}
                  />
                ) : (
                  <p className="text-sm text-zinc-400">
                    {qrExpired ? 'This QR expired. Refresh it to get a new Xaman request.' : 'QR image unavailable. Use Open in Xaman or scan from another device.'}
                  </p>
                )}
                <div className="flex flex-wrap gap-2 items-center">
                  <a href={regularKeyQr.url} target="_blank" rel="noreferrer" className="btn btn-secondary">
                    Open in Xaman
                  </a>
                  <button type="button" className="btn btn-secondary" disabled={busy} onClick={() => startRegularKeyQr(true)}>
                    Refresh QR
                  </button>
                  <button type="button" className="btn btn-primary" disabled={busy} onClick={() => verifyRegularKey(false)}>
                    Verify RegularKey
                  </button>
                </div>
                <p className="text-xs text-zinc-500">
                  Waiting for Xaman. After you approve SetRegularKey, this page checks the ledger and opens the desk controls.
                </p>
              </div>
            )}

            <p className="text-xs text-zinc-500">
              {regularKeyOnboardingFallbackNote()}{' '}
              <a href={XRPL_SERVICES_TOOLS_URL} target="_blank" rel="noreferrer" className="text-dcp-teal hover:underline">
                xrpl.services/tools
              </a>
            </p>
          </section>
        ) : null}

        {xamanSign && !onboarding ? (
          <div className="card p-5 mt-6 text-sm text-zinc-300 space-y-3">
            <div className="flex justify-between gap-3 items-start">
              <p>{xamanSign.label} If a popup was blocked, use the link or QR code below.</p>
              <button type="button" className="text-dcp-teal shrink-0" onClick={() => setXamanSign(null)}>
                Dismiss
              </button>
            </div>
            {xamanSign.qr ? (
              <img src={xamanSign.qr} alt="Xaman request QR" className="mx-auto rounded-lg bg-white p-2" width={180} height={180} />
            ) : null}
            <a href={xamanSign.url} target="_blank" rel="noreferrer" className="text-dcp-teal hover:underline break-all">
              Open Xaman
            </a>
          </div>
        ) : null}

        {view && !onboarding ? (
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
              <button type="button" className="btn btn-secondary" disabled={busy} onClick={() => post('/api/v1/public/auto/revoke', undefined, 'Approve this RegularKey revoke in Xaman.')}>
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
              <button
                type="button"
                className="btn btn-secondary"
                disabled={busy || !view.config.regularKeyVerifiedAt}
                onClick={() => post('/api/v1/public/auto', { mode: view.config.mode === 'live' ? 'shadow' : 'live' })}
              >
                {view.config.mode === 'live' ? 'Switch to shadow' : 'Switch to live'}
              </button>
            </div>

            <div className="border-t border-zinc-800 pt-4 space-y-3">
              <div className="text-sm text-zinc-400">Prepaid fee credit</div>
              <p className="text-xs text-zinc-500">
                Auto-trade fee {view.config.feePct}% · prepaid balance {view.config.feeBalanceXrp} XRP.
                Top-ups are Payment requests you approve in Xaman. The automated signer cannot send payments.
              </p>
              <div className="flex flex-wrap gap-2 items-end">
                <label className="block text-sm text-zinc-400">Top-up XRP
                  <input className="input w-32 mt-1" value={topupXrp} onChange={(e) => setTopupXrp(e.target.value)} />
                </label>
                <button
                  type="button"
                  className="btn btn-secondary"
                  disabled={busy}
                  onClick={async () => {
                    const data = await post('/api/v1/public/auto/fees', { xrp: Number(topupXrp) }, 'Approve this fee top-up in Xaman.');
                    if (data?.uuid) setTopupUuid(data.uuid);
                  }}
                >
                  Top up in Xaman
                </button>
                {topupUuid ? (
                  <button
                    type="button"
                    className="btn btn-secondary"
                    disabled={busy}
                    onClick={async () => {
                      const data = await post('/api/v1/public/auto/fees', { uuid: topupUuid });
                      if (data && !data.pending) setXamanSign(null);
                    }}
                  >
                    Confirm top-up
                  </button>
                ) : null}
              </div>
            </div>

            <p className="text-xs text-zinc-500">
              Fee model {view.config.feeModel} · prepaid balance {view.config.feeBalanceXrp} XRP · fee {view.config.feePct}%.
              Manual Xaman trades stay on the <Link href="/trade" className="text-dcp-teal">trade desk</Link>.
            </p>
          </section>
        ) : !view ? (
          <p className="text-zinc-400 mt-8">Loading your auto-trade desk…</p>
        ) : null}
      </main>
      <SiteFooter />
    </div>
  );
}
