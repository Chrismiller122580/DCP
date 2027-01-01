'use client';

import Link from 'next/link';
import { useEffect, useState, type FormEvent } from 'react';
import { SiteFooter } from '@/components/site-footer';
import { SiteHeader } from '@/components/site-header';
import { XamanSigninWait } from '@/components/xaman-signin-wait';
import { browserSessionStorage } from '@/lib/browserMemberStorage';
import { referralFromJoinLocation } from '@/lib/joinInvite';
import { nextJoinHandoff } from '@/lib/joinSigninHandoff';
import { fetchMemberSession } from '@/lib/memberClientSession';
import { JOIN_COPY, TRADER_CTAS } from '@/lib/traderCopy';
import { finishXamanSigninToAuto, pollXamanSigninOnce, startXamanSignin } from '@/lib/xamanSigninClient';
import { XAMAN_SIGNIN_POLL_INTERVAL_MS } from '@/lib/xamanSigninPoll';
import {
  clearPendingXamanSignin,
  loginPathWithoutSignin,
  pathWithSignin,
  persistPendingXamanSignin,
  resolvePendingXamanSignin,
} from '@/lib/xamanSigninPersist';

function syncSigninQuery(uuid: string | null) {
  const next = uuid
    ? pathWithSignin(window.location.pathname, window.location.search, uuid)
    : loginPathWithoutSignin(window.location.pathname, window.location.search);
  const current = window.location.pathname + window.location.search;
  if (current !== next) window.history.replaceState({}, '', next);
}

export function JoinDesk({ codeParam }: { codeParam?: string }) {
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [wallet, setWallet] = useState('');
  const [referredBy, setReferredBy] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [uuid, setUuid] = useState<string | null>(null);
  const [xamanUrl, setXamanUrl] = useState<string | null>(null);
  const [qr, setQr] = useState<string | null>(null);

  useEffect(() => {
    const code = referralFromJoinLocation({
      pathname: window.location.pathname,
      search: window.location.search,
      codeParam,
    });
    if (code) setReferredBy(code);

    fetchMemberSession()
      .then((member) => {
        if (member) finishXamanSigninToAuto();
      })
      .catch(() => {});

    const pending = resolvePendingXamanSignin({
      search: window.location.search,
      storage: browserSessionStorage(),
    });
    if (!pending) return;
    persistPendingXamanSignin(browserSessionStorage(), pending);
    setUuid(pending.uuid);
    setXamanUrl(pending.url);
    setQr(pending.qr);
    setBusy(true);
    syncSigninQuery(pending.uuid);
  }, [codeParam]);

  useEffect(() => {
    if (!uuid) return;
    let cancelled = false;
    let consecutiveTransientFailures = 0;
    let timer = 0;

    function stopPolling(message: string) {
      window.clearInterval(timer);
      setError(message);
      setBusy(false);
      setUuid(null);
      setXamanUrl(null);
      setQr(null);
      clearPendingXamanSignin(browserSessionStorage());
      syncSigninQuery(null);
    }

    timer = window.setInterval(async () => {
      const result = await pollXamanSigninOnce(uuid, consecutiveTransientFailures);
      if (cancelled) return;
      if (result.kind === 'pending') {
        consecutiveTransientFailures = 0;
        return;
      }
      if (result.kind === 'retry') {
        consecutiveTransientFailures = result.consecutiveTransientFailures;
        return;
      }
      if (result.kind === 'error') {
        stopPolling(result.message);
        return;
      }
      window.clearInterval(timer);
      finishXamanSigninToAuto();
    }, XAMAN_SIGNIN_POLL_INTERVAL_MS);

    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [uuid]);

  async function openDesk(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError('');
    setXamanUrl(null);
    setQr(null);
    setUuid(null);
    clearPendingXamanSignin(browserSessionStorage());
    syncSigninQuery(null);
    try {
      const res = await fetch('/api/v1/public/join', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name, email, wallet, referredBy }),
      });
      const data = await res.json().catch(() => ({}));
      const handoff = nextJoinHandoff({
        ok: res.ok,
        status: res.status,
        code: data.code,
        error: data.error,
        email,
        wallet,
      });
      if (handoff.action === 'error') throw new Error(handoff.message);
      const pending = await startXamanSignin(handoff.email, handoff.wallet);
      setUuid(pending.uuid || null);
      setXamanUrl(pending.url);
      setQr(pending.qr);
      if (pending.uuid) syncSigninQuery(pending.uuid);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not open the desk.');
      setBusy(false);
    }
  }

  return (
    <div className="min-h-screen text-white flex flex-col">
      <SiteHeader />
      <main className="flex-1 max-w-3xl mx-auto px-4 py-10 w-full">
        <span className="dcp-badge">{JOIN_COPY.badge}</span>
        <h1 className="text-3xl md:text-5xl font-semibold mt-4 leading-tight">{JOIN_COPY.title}</h1>
        <p className="text-zinc-300 mt-4 text-lg">
          {JOIN_COPY.lede}
        </p>

        <form onSubmit={openDesk} className="card p-5 mt-8 space-y-3">
          <h2 className="text-xl font-semibold">{referredBy ? 'Join with ' + referredBy : 'Create my desk'}</h2>
          <input className="w-full bg-zinc-900 border border-zinc-700 rounded-lg px-3 py-3" placeholder="Name" value={name} onChange={(e) => setName(e.target.value)} disabled={!!uuid} />
          <input className="w-full bg-zinc-900 border border-zinc-700 rounded-lg px-3 py-3" placeholder="Email" value={email} onChange={(e) => setEmail(e.target.value)} disabled={!!uuid} />
          <input className="w-full bg-zinc-900 border border-zinc-700 rounded-lg px-3 py-3" placeholder="Xaman r-address" value={wallet} onChange={(e) => setWallet(e.target.value.trim())} disabled={!!uuid} />
          <input className="w-full bg-zinc-900 border border-zinc-700 rounded-lg px-3 py-3" placeholder="Referral code, if you have one" value={referredBy} onChange={(e) => setReferredBy(e.target.value.toUpperCase())} disabled={!!uuid} />
          {error ? <div className="text-red-300 text-sm">{error}</div> : null}
          {uuid ? <XamanSigninWait url={xamanUrl} qr={qr} /> : null}
          <button className="btn btn-primary w-full py-3" disabled={busy}>{busy ? 'Waiting for Xaman…' : 'Create desk and sign in'}</button>
          <p className="text-xs text-zinc-500">
            The desk is created first. Xaman SignIn then proves you own the wallet. DCP never asks for secret numbers.
          </p>
          <p className="text-sm text-zinc-400">
            Already signed in?{' '}
            <Link href={TRADER_CTAS.openDesk.href} className="text-dcp-teal hover:underline">{TRADER_CTAS.openDesk.label}</Link>
            {' · '}
            <Link href={TRADER_CTAS.connectXaman.href} className="text-dcp-teal hover:underline">{TRADER_CTAS.connectXaman.label}</Link>
          </p>
        </form>
      </main>
      <SiteFooter />
    </div>
  );
}
