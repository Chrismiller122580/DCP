'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { SiteFooter } from '@/components/site-footer';
import { SiteHeader } from '@/components/site-header';
import { XamanSigninWait } from '@/components/xaman-signin-wait';
import { browserLocalStorage, browserSessionStorage } from '@/lib/browserMemberStorage';
import { joinPathForCode } from '@/lib/joinInvite';
import {
  fetchMemberSession,
  logoutMemberSession,
  memberRequestInit,
  readLocalMember,
  resolveTradeMember,
  signOutMemberSession,
  writeLocalMember,
  type LocalMember,
} from '@/lib/memberClientSession';
import {
  isTutorialDismissed,
  setTutorialDismissed,
  shouldShowTraderTutorial,
  tutorialMemberKey,
} from '@/lib/traderTutorial';
import { TRADE_COPY, TRADE_STEPS, TRADER_CTAS } from '@/lib/traderCopy';
import { finishXamanSigninToAuto, pollXamanSigninOnce } from '@/lib/xamanSigninClient';
import { XAMAN_SIGNIN_POLL_INTERVAL_MS } from '@/lib/xamanSigninPoll';
import {
  clearPendingXamanSignin,
  loginPathWithoutSignin,
  pathWithSignin,
  persistPendingXamanSignin,
  resolvePendingXamanSignin,
} from '@/lib/xamanSigninPersist';

type Service = { feePct: number; feeWallet: string; adminCode: string; xamanReady: boolean; joinUrl: string };
type Member = LocalMember & { name: string; email: string; wallet: string; code: string; referredBy: string | null };
type Name = { token: string; currency: string; issuer: string };
type Holding = Name & { balance: string };

export default function TradePage() {
  const [service, setService] = useState<Service | null>(null);
  const [member, setMember] = useState<Member | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [xrp, setXrp] = useState<number | null>(null);
  const [funded, setFunded] = useState(true);
  const [holdings, setHoldings] = useState<Holding[]>([]);
  const [traded, setTraded] = useState<Name[]>([]);
  const [picked, setPicked] = useState('');
  const [spend, setSpend] = useState('25');
  const [tokens, setTokens] = useState('');
  const [note, setNote] = useState('');
  const [copied, setCopied] = useState(false);
  const [tutorialDismissed, setTutorialDismissedState] = useState(false);
  const [signinUuid, setSigninUuid] = useState<string | null>(null);
  const [xamanUrl, setXamanUrl] = useState<string | null>(null);
  const [qr, setQr] = useState<string | null>(null);

  function applyMember(next: Member | null) {
    setMember(next);
    setTutorialDismissedState(next ? isTutorialDismissed(localStorage, tutorialMemberKey(next)) : false);
  }

  function syncSigninQuery(uuid: string | null) {
    const next = uuid
      ? pathWithSignin(window.location.pathname, window.location.search, uuid)
      : loginPathWithoutSignin(window.location.pathname, window.location.search);
    const current = window.location.pathname + window.location.search;
    if (current !== next) window.history.replaceState({}, '', next);
  }

  useEffect(() => {
    const ref = new URLSearchParams(window.location.search).get('ref') || '';
    if (ref) {
      window.location.replace(joinPathForCode(ref));
      return;
    }
    const localMember = readLocalMember(browserLocalStorage());
    fetchMemberSession()
      .then((sessionMember) => {
        const resolved = resolveTradeMember({
          sessionMember,
          localMember,
        });
        if (resolved.member?.wallet && resolved.member.email && resolved.member.name && resolved.member.code) {
          applyMember(resolved.member as Member);
          if (resolved.source === 'session') writeLocalMember(browserLocalStorage(), resolved.member);
        } else if (localMember?.wallet) {
          applyMember(localMember as Member);
        }
      })
      .catch(() => {
        if (localMember?.wallet) applyMember(localMember as Member);
      });
    fetch('/api/v1/public/service').then((r) => r.json()).then(setService).catch(() => {});

    const pending = resolvePendingXamanSignin({
      search: window.location.search,
      storage: browserSessionStorage(),
    });
    if (!pending) return;
    persistPendingXamanSignin(browserSessionStorage(), pending);
    setSigninUuid(pending.uuid);
    setXamanUrl(pending.url);
    setQr(pending.qr);
    setBusy(true);
    syncSigninQuery(pending.uuid);
  }, []);

  useEffect(() => {
    if (!signinUuid) return;
    let cancelled = false;
    let consecutiveTransientFailures = 0;
    let timer = 0;

    function stopPolling(message: string) {
      window.clearInterval(timer);
      setError(message);
      setBusy(false);
      setSigninUuid(null);
      setXamanUrl(null);
      setQr(null);
      clearPendingXamanSignin(browserSessionStorage());
      syncSigninQuery(null);
    }

    timer = window.setInterval(async () => {
      const result = await pollXamanSigninOnce(signinUuid, consecutiveTransientFailures);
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
  }, [signinUuid]);

  useEffect(() => {
    if (!member?.wallet) return;
    fetch('/api/v1/public/wallet?account=' + member.wallet)
      .then((r) => r.json())
      .then((data) => {
        setXrp(Number(data.xrp) || 0);
        setFunded(data.funded !== false);
        setHoldings(Array.isArray(data.holdings) ? data.holdings : []);
        setTraded(Array.isArray(data.traded) ? data.traded : []);
      })
      .catch(() => {});
  }, [member?.wallet]);

  function share() {
    if (!member) return;
    const url = window.location.origin + '/join/' + member.code;
    navigator.clipboard.writeText(url).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    });
  }

  async function signOut() {
    await signOutMemberSession({
      logout: logoutMemberSession,
      localStorage: browserLocalStorage(),
      sessionStorage: browserSessionStorage(),
    });
    applyMember(null);
    setNote('');
    setSigninUuid(null);
    setXamanUrl(null);
    setQr(null);
  }

  function hideTutorial() {
    setTutorialDismissed(localStorage, tutorialMemberKey(member), true);
    setTutorialDismissedState(true);
  }

  function showTutorial() {
    setTutorialDismissed(localStorage, tutorialMemberKey(member), false);
    setTutorialDismissedState(false);
  }

  const choice = traded.find((row) => row.token + row.issuer === picked);
  const fee = service ? Math.round(Number(spend || 0) * (service.feePct / 100) * 1e6) / 1e6 : 0;

  async function sign(step: 'fee' | 'trade') {
    if (!member) return;
    setBusy(true);
    setNote('');
    try {
      const res = await fetch('/api/v1/public/sign', {
        method: 'POST',
        ...memberRequestInit(member),
        body: JSON.stringify({
          step,
          xrp: Number(spend),
          currency: choice?.currency,
          issuer: choice?.issuer,
          tokens,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.url) throw new Error(data.error || 'Xaman did not open.');
      setNote(step === 'fee' ? 'Fee request opened in Xaman. Sign that first.' : 'Buy request opened in Xaman.');
      window.open(data.url, '_blank', 'noopener,noreferrer');
    } catch (err) {
      setNote(err instanceof Error ? err.message : 'Could not open Xaman.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="min-h-screen text-white flex flex-col">
      <SiteHeader />
      <main className="flex-1 max-w-3xl mx-auto px-4 py-10 w-full">
        <span className="dcp-badge">{TRADE_COPY.badge}</span>
        <h1 className="text-3xl md:text-5xl font-semibold mt-4 leading-tight">{TRADE_COPY.title}</h1>
        <p className="text-zinc-300 mt-4 text-lg">
          {TRADE_COPY.lede}
        </p>
        <div className="mt-8 flex flex-wrap gap-3">
          <Link href={TRADER_CTAS.connectXaman.href} className="btn btn-primary px-6 py-3">
            {TRADER_CTAS.connectXaman.label}
          </Link>
          <Link href={TRADER_CTAS.openDesk.href} className="btn btn-secondary px-6 py-3">
            {TRADER_CTAS.openDesk.label}
          </Link>
          <Link href={TRADER_CTAS.joinInvite.href} className="btn btn-secondary px-6 py-3">
            {TRADER_CTAS.joinInvite.label}
          </Link>
        </div>
        <p className="text-sm text-zinc-500 mt-4">
          {member ? TRADE_COPY.signedInHint : TRADE_COPY.unsignedHint}
        </p>

        {!member && (
          <div className="card p-5 mt-8 space-y-3">
            <h2 className="text-xl font-semibold">{TRADE_COPY.createDeskCta}</h2>
            <p className="text-sm text-zinc-400">
              New desks start on the invite page, then Xaman SignIn opens the trading desk.
            </p>
            {error && <div className="text-red-300 text-sm">{error}</div>}
            {signinUuid ? <XamanSigninWait url={xamanUrl} qr={qr} /> : null}
            <Link href={TRADER_CTAS.joinInvite.href} className="btn btn-primary w-full py-3 text-center">
              {TRADER_CTAS.joinInvite.label}
            </Link>
          </div>
        )}

        {shouldShowTraderTutorial({ signedIn: !!member, dismissed: tutorialDismissed }) && (
          <div className="mt-8">
            <div className="flex items-center justify-between gap-3">
              <h2 className="text-xl font-semibold">Setup walkthrough</h2>
              <button type="button" onClick={hideTutorial} className="text-sm text-dcp-teal">Hide walkthrough</button>
            </div>
            <ol className="mt-4 space-y-3">
              {TRADE_STEPS.map((step, i) => (
                <li key={step.title} className="card p-4 flex gap-4">
                  <div className="text-dcp-teal font-semibold">{i + 1}</div>
                  <div>
                    <div className="font-medium">{step.title}</div>
                    <p className="text-sm text-zinc-400 mt-1">{step.body}</p>
                  </div>
                </li>
              ))}
            </ol>
          </div>
        )}

        {member && tutorialDismissed && (
          <p className="mt-6 text-sm">
            <button type="button" onClick={showTutorial} className="text-dcp-teal hover:underline">Show setup walkthrough</button>
          </p>
        )}

        {member && (
          <section className="card p-5 mt-8 space-y-4">
            <div className="flex justify-between items-start gap-3">
              <div>
                <div className="text-sm text-zinc-400">Signed in</div>
                <div className="text-xl font-semibold">{member.name}</div>
                <div className="text-sm text-zinc-400 break-all">{member.wallet}</div>
              </div>
              <div className="flex flex-col items-end gap-2">
                <Link href={TRADER_CTAS.openDesk.href} className="text-sm text-dcp-teal hover:underline">{TRADER_CTAS.openDesk.label}</Link>
                <button type="button" onClick={signOut} className="text-sm text-dcp-teal">Sign out</button>
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="rounded-xl bg-zinc-900 p-3">
                <div className="text-xs text-zinc-400">XRP</div>
                <div className="text-2xl font-semibold">{xrp == null ? '…' : xrp.toLocaleString(undefined, { maximumFractionDigits: 2 })}</div>
                {!funded && <div className="text-xs text-amber-300 mt-1">This account is not funded yet.</div>}
              </div>
              <div className="rounded-xl bg-zinc-900 p-3">
                <div className="text-xs text-zinc-400">Your referral code</div>
                <div className="text-2xl font-semibold">{member.code}</div>
                <button type="button" onClick={share} className="text-sm text-dcp-teal mt-1">{copied ? 'Copied' : 'Copy invite link'}</button>
              </div>
            </div>
            {member.referredBy && <div className="text-sm text-zinc-400">Joined with {member.referredBy}</div>}

            <div>
              <div className="text-sm text-zinc-400 mb-2">Holdings</div>
              {holdings.length === 0 && <div className="text-sm text-zinc-500">No tokens yet. Open a trust line in Xaman, then buy.</div>}
              {holdings.map((row) => (
                <div key={row.issuer + row.token} className="flex justify-between text-sm py-1">
                  <span>{row.token}</span>
                  <span>{Number(row.balance).toLocaleString()}</span>
                </div>
              ))}
            </div>

            <div className="border-t border-zinc-800 pt-4 space-y-3">
              <h2 className="font-semibold">{TRADE_COPY.manualTitle}</h2>
              <p className="text-sm text-zinc-400">
                Manual buys still sign in Xaman. Auto trade stays on the{' '}
                <Link href={TRADER_CTAS.openDesk.href} className="text-dcp-teal hover:underline">trading desk</Link>.
              </p>
              <label className="block text-sm text-zinc-400">Spend XRP
                <input className="mt-1 w-full bg-zinc-900 border border-zinc-700 rounded-lg px-3 py-3 text-white" value={spend} onChange={(e) => setSpend(e.target.value)} />
              </label>
              <label className="block text-sm text-zinc-400">Token
                <select className="mt-1 w-full bg-zinc-900 border border-zinc-700 rounded-lg px-3 py-3 text-white" value={picked} onChange={(e) => setPicked(e.target.value)}>
                  <option value="">Choose a name</option>
                  {traded.map((row) => (
                    <option key={row.token + row.issuer} value={row.token + row.issuer}>{row.token}</option>
                  ))}
                </select>
              </label>
              <label className="block text-sm text-zinc-400">Tokens to buy
                <input className="mt-1 w-full bg-zinc-900 border border-zinc-700 rounded-lg px-3 py-3 text-white" value={tokens} onChange={(e) => setTokens(e.target.value)} placeholder="Amount of the token" />
              </label>
              <div className="text-sm text-zinc-300">Fee {fee} XRP · {service?.feePct}% goes to the operator before the buy.</div>
              <div className="flex flex-wrap gap-2">
                <button type="button" className="btn btn-primary" disabled={busy} onClick={() => sign('fee')}>Pay fee in Xaman</button>
                <button type="button" className="btn btn-secondary" disabled={busy || !choice} onClick={() => sign('trade')}>Sign the buy in Xaman</button>
              </div>
              {note && <div className="text-sm text-cyan-200">{note}</div>}
              {service && !service.xamanReady && <div className="text-sm text-amber-200">Signing opens after the operator connects the Xaman API key. Your account and referral code already work.</div>}
            </div>
          </section>
        )}

        <p className="text-sm text-zinc-500 mt-8">
          {TRADE_COPY.merchantNote}{' '}
          <Link href="/onboarding" className="text-dcp-teal">Merchant account</Link>
        </p>
      </main>
      <SiteFooter />
    </div>
  );
}
