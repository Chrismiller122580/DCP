'use client';

import { useEffect, useState } from 'react';
import { AppHeader } from '@/components/app-header';
import { adminSessionToken } from '@/lib/adminSession';

type Member = { name: string; email: string; wallet: string; code: string; referredBy: string | null; createdAt: string };
type View = { feePct: number; feeWallet: string; adminCode: string; joinUrl: string; xamanReady: boolean; xamanKeySet?: boolean; members: Member[] };

export default function MembersPage() {
  const [view, setView] = useState<View | null>(null);
  const [feePct, setFeePct] = useState('1');
  const [feeWallet, setFeeWallet] = useState('');
  const [xamanKey, setXamanKey] = useState('');
  const [xamanSecret, setXamanSecret] = useState('');
  const [note, setNote] = useState('');
  const [copied, setCopied] = useState(false);

  function headers() {
    return { 'Content-Type': 'application/json', authorization: 'Bearer ' + (adminSessionToken()) };
  }

  function load() {
    fetch('/api/v1/public/join', { headers: { authorization: 'Bearer ' + adminSessionToken() } })
      .then((r) => r.json())
      .then((data) => {
        setView(data);
        setFeePct(String(data.feePct ?? 1));
        setFeeWallet(data.feeWallet || '');
      })
      .catch(() => setNote('Could not load members.'));
  }

  useEffect(() => { load(); }, []);

  async function save(extra: Record<string, unknown> = {}) {
    setNote('');
    const res = await fetch('/api/v1/public/service', {
      method: 'POST',
      headers: headers(),
      body: JSON.stringify({ feePct: Number(feePct), feeWallet, xamanKey, xamanSecret, ...extra }),
    });
    const data = await res.json();
    if (!res.ok) { setNote(data.error || 'Save failed.'); return; }
    setView(data);
    setXamanKey('');
    setXamanSecret('');
    setNote('Saved.');
  }

  function copy() {
    if (!view) return;
    const url = window.location.origin + '/join/' + view.adminCode;
    navigator.clipboard.writeText(url).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    });
  }

  return (
    <div className="min-h-screen text-white">
      <AppHeader subtitle="ADMIN PORTAL" active="admin" />
      <div className="max-w-3xl mx-auto px-4 py-8 space-y-4">
        <h1 className="text-2xl font-semibold">Public desk</h1>
        <p className="text-sm text-cyan-200/70">People trade from their own Xaman wallet. The fee on each trade is paid to your wallet.</p>
        {view && (
          <div className="rounded-xl border border-cyan-900/40 bg-black/30 p-4">
            <div className="text-xs tracking-widest text-cyan-300">YOUR REFERRAL CODE</div>
            <div className="text-3xl font-semibold mt-1">{view.adminCode}</div>
            <button type="button" onClick={copy} className="text-sm text-cyan-300 mt-2">{copied ? 'Copied' : 'Copy invite link'}</button>
            <button type="button" onClick={() => save({ newAdminCode: true })} className="text-sm text-cyan-200/60 ml-4">New code</button>
          </div>
        )}
        <div className="rounded-xl border border-cyan-900/40 bg-black/30 p-4 space-y-3">
          <label className="block text-sm text-cyan-200/80">Service fee %
            <input className="mt-1 w-full bg-slate-900 border border-cyan-800 rounded-lg px-3 py-2" value={feePct} onChange={(e) => setFeePct(e.target.value)} />
          </label>
          <label className="block text-sm text-cyan-200/80">Fee wallet
            <input className="mt-1 w-full bg-slate-900 border border-cyan-800 rounded-lg px-3 py-2" value={feeWallet} onChange={(e) => setFeeWallet(e.target.value.trim())} />
          </label>
          <label className="block text-sm text-cyan-200/80">Xaman API key
            <input className="mt-1 w-full bg-slate-900 border border-cyan-800 rounded-lg px-3 py-2" value={xamanKey} onChange={(e) => setXamanKey(e.target.value)} placeholder={view?.xamanKeySet ? 'Saved. Paste a new key to replace it.' : 'From the Xaman developer console'} />
          </label>
          <label className="block text-sm text-cyan-200/80">Xaman API secret
            <input type="password" className="mt-1 w-full bg-slate-900 border border-cyan-800 rounded-lg px-3 py-2" value={xamanSecret} onChange={(e) => setXamanSecret(e.target.value)} placeholder="Not shown again" />
          </label>
          <button type="button" onClick={() => save()} className="rounded-lg px-4 py-2 bg-cyan-500 text-white font-medium">Save</button>
          {note && <div className="text-sm text-cyan-100">{note}</div>}
          {view && <div className="text-sm text-cyan-200/60">Xaman signing is {view.xamanReady || view.xamanKeySet ? 'connected' : 'not connected'}.</div>}
        </div>
        <div className="space-y-2">
          {(view?.members || []).map((member) => (
            <div key={member.code} className="rounded-xl border border-cyan-950 px-4 py-3">
              <div className="flex justify-between gap-3">
                <div className="font-medium">{member.name}</div>
                <div className="text-cyan-300">{member.code}</div>
              </div>
              <div className="text-sm text-cyan-200/70 break-all">{member.wallet}</div>
              <div className="text-xs text-cyan-200/50">{member.email}{member.referredBy ? ` · via ${member.referredBy}` : ''}</div>
            </div>
          ))}
          {view && view.members.length === 0 && <div className="text-cyan-200/60">No public accounts yet.</div>}
        </div>
      </div>
    </div>
  );
}
