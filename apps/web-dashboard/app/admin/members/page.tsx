'use client';

import { useEffect, useState } from 'react';
import { AppHeader } from '@/components/app-header';
import { adminSessionToken } from '@/lib/adminSession';

type Member = { name: string; email: string; wallet: string; code: string; referredBy: string | null; createdAt: string };
type OnboardingMember = Member & {
  id: string;
  signer: { provisioned: boolean; address: string | null };
  regularKeyVerifiedAt: string | null;
  autoTrade: { enabled: boolean; mode: string };
  lastScan: { decision: string | null; at: string | null; scanCount?: number };
  fees: { balanceXrp: number; feePct: number };
};
type View = { feePct: number; feeWallet: string; adminCode: string; joinUrl: string; xamanReady: boolean; xamanKeySet?: boolean; members: Member[] };
type XamanHelp = { url: string; qr: string | null; uuid: string };

function formatWhen(value: string | null | undefined) {
  if (!value) return '';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleString();
}

export default function MembersPage() {
  const [view, setView] = useState<View | null>(null);
  const [members, setMembers] = useState<OnboardingMember[]>([]);
  const [feePct, setFeePct] = useState('1');
  const [feeWallet, setFeeWallet] = useState('');
  const [xamanKey, setXamanKey] = useState('');
  const [xamanSecret, setXamanSecret] = useState('');
  const [note, setNote] = useState('');
  const [copied, setCopied] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [memberNotes, setMemberNotes] = useState<Record<string, string>>({});
  const [payloads, setPayloads] = useState<Record<string, XamanHelp>>({});
  const [copiedLink, setCopiedLink] = useState<string | null>(null);
  const [onboardingLoaded, setOnboardingLoaded] = useState(false);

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
    fetch('/api/v1/admin/members', { headers: { authorization: 'Bearer ' + adminSessionToken() } })
      .then(async (r) => {
        const data = await r.json();
        if (!r.ok) throw new Error(data.error || 'Could not load onboarding status.');
        setMembers(Array.isArray(data.members) ? data.members : []);
        setOnboardingLoaded(true);
      })
      .catch(() => setNote('Could not load member onboarding status.'));
  }

  useEffect(() => {
    try {
      const saved = sessionStorage.getItem('admin-member-xaman');
      if (saved) setPayloads(JSON.parse(saved));
    } catch {
      sessionStorage.removeItem('admin-member-xaman');
    }
    load();
  }, []);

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

  function copyPayload(memberId: string, url: string) {
    navigator.clipboard.writeText(url).then(() => {
      setCopiedLink(memberId);
      setTimeout(() => setCopiedLink((current) => (current === memberId ? null : current)), 1500);
    });
  }

  async function runAction(member: OnboardingMember, action: string, extra: Record<string, unknown> = {}) {
    setBusyId(member.id);
    setMemberNotes((current) => ({ ...current, [member.id]: '' }));
    try {
      const res = await fetch('/api/v1/admin/members', {
        method: 'POST',
        headers: headers(),
        body: JSON.stringify({ memberId: member.id, action, ...extra }),
      });
      const data = await res.json().catch(() => ({}));
      if (data.member) {
        setMembers((current) => current.map((row) => (row.id === member.id ? data.member : row)));
      }
      if (action === 'regular-key' && data.url) {
        setPayloads((current) => {
          const next = {
            ...current,
            [member.id]: { url: data.url, qr: data.qr || null, uuid: data.uuid },
          };
          sessionStorage.setItem('admin-member-xaman', JSON.stringify(next));
          return next;
        });
      }
      if (!res.ok) {
        setMemberNotes((current) => ({ ...current, [member.id]: data.error || 'Request failed.' }));
        return;
      }
      const success = action === 'provision'
        ? 'Signer provisioned. Generate a Xaman SetRegularKey link for the trader to approve.'
        : action === 'regular-key'
          ? 'Xaman SetRegularKey link ready. The trader must approve it in their own Xaman.'
          : action === 'verify'
            ? 'RegularKey verified on ledger at ' + formatWhen(data.verifiedAt)
            : extra.enabled
              ? 'Shadow auto-trade is on.'
              : 'Auto-trade is off.';
      setMemberNotes((current) => ({ ...current, [member.id]: data.note || success }));
    } catch {
      setMemberNotes((current) => ({ ...current, [member.id]: 'Request failed.' }));
    } finally {
      setBusyId(null);
    }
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
        <div className="space-y-3">
          <p className="text-sm text-cyan-200/70">
            Help a trader finish onboarding without taking custody. You can provision their isolated signer, hand them a Xaman SetRegularKey link, and re-check the ledger. You cannot sign for them, export keys, or switch them to live mode.
          </p>
          {members.map((member) => {
            const payload = payloads[member.id];
            const busy = busyId === member.id;
            return (
              <div key={member.id || member.code} className="rounded-xl border border-cyan-950 px-4 py-3 space-y-3">
                <div className="flex justify-between gap-3">
                  <div className="font-medium">{member.name}</div>
                  <div className="text-cyan-300">{member.code}</div>
                </div>
                <div className="text-sm text-cyan-200/70 break-all">{member.wallet}</div>
                <div className="text-xs text-cyan-200/50">{member.email}{member.referredBy ? ` · via ${member.referredBy}` : ''}</div>
                <div className="grid gap-2 sm:grid-cols-2 text-sm">
                  <div className="rounded-lg bg-black/30 px-3 py-2">
                    <div className="text-xs text-cyan-200/50">Signer provisioned</div>
                    <div>{member.signer.provisioned ? 'Yes' : 'No'}</div>
                    {member.signer.address ? <div className="text-xs break-all text-cyan-200/70">{member.signer.address}</div> : null}
                  </div>
                  <div className="rounded-lg bg-black/30 px-3 py-2">
                    <div className="text-xs text-cyan-200/50">RegularKey on ledger</div>
                    <div>{member.regularKeyVerifiedAt ? 'Verified at ' + formatWhen(member.regularKeyVerifiedAt) : 'Not verified'}</div>
                  </div>
                  <div className="rounded-lg bg-black/30 px-3 py-2">
                    <div className="text-xs text-cyan-200/50">Auto-trade</div>
                    <div>{member.autoTrade.enabled ? 'On' : 'Off'} · {member.autoTrade.mode}</div>
                  </div>
                  <div className="rounded-lg bg-black/30 px-3 py-2">
                    <div className="text-xs text-cyan-200/50">Last scan</div>
                    <div>{member.lastScan.decision ? member.lastScan.decision + (member.lastScan.at ? ' · ' + formatWhen(member.lastScan.at) : '') : 'No scan yet'}</div>
                  </div>
                  <div className="rounded-lg bg-black/30 px-3 py-2 sm:col-span-2">
                    <div className="text-xs text-cyan-200/50">Prepaid fees</div>
                    <div>{member.fees.balanceXrp} XRP · {member.fees.feePct}%</div>
                  </div>
                </div>
                <div className="flex flex-wrap gap-2">
                  <button type="button" disabled={busy || member.signer.provisioned} title={member.signer.provisioned ? 'Signer already provisioned' : 'Create this member’s isolated RegularKey signer'} onClick={() => runAction(member, 'provision')} className="rounded-lg px-3 py-1.5 bg-cyan-500 text-white text-sm disabled:opacity-50">
                    Provision signer
                  </button>
                  <button type="button" disabled={busy || !member.signer.provisioned} title={member.signer.provisioned ? 'Create a Xaman SetRegularKey request for the trader to approve' : 'Provision a signer first'} onClick={() => runAction(member, 'regular-key')} className="rounded-lg px-3 py-1.5 border border-cyan-700 text-sm disabled:opacity-50">
                    Generate Xaman SetRegularKey
                  </button>
                  <button type="button" disabled={busy || !member.signer.provisioned} title={member.signer.provisioned ? 'Check the XRP Ledger for this RegularKey now' : 'Provision a signer first'} onClick={() => runAction(member, 'verify')} className="rounded-lg px-3 py-1.5 border border-cyan-700 text-sm disabled:opacity-50">
                    Verify on ledger
                  </button>
                  <button
                    type="button"
                    disabled={busy || (!member.autoTrade.enabled && !member.regularKeyVerifiedAt) || member.autoTrade.mode === 'live'}
                    title={member.autoTrade.mode === 'live' ? 'Live auto-trade can only be changed by the trader on /auto' : !member.regularKeyVerifiedAt && !member.autoTrade.enabled ? 'Verify the RegularKey on ledger first' : 'Toggle shadow auto-trade'}
                    onClick={() => runAction(member, 'set-enabled', { enabled: !member.autoTrade.enabled })}
                    className="rounded-lg px-3 py-1.5 border border-cyan-700 text-sm disabled:opacity-50"
                  >
                    {member.autoTrade.enabled ? 'Turn shadow auto-trade off' : 'Turn shadow auto-trade on'}
                  </button>
                </div>
                {memberNotes[member.id] ? <div className="text-sm text-cyan-100">{memberNotes[member.id]}</div> : null}
                {payload ? (
                  <div className="rounded-lg border border-cyan-900/50 bg-black/20 p-3 space-y-2">
                    <div className="text-xs tracking-widest text-cyan-300">LATEST XAMAN SETREGULARKEY</div>
                    <p className="text-xs text-cyan-200/60">Hand this to the trader. They approve it in their own Xaman. This page does not sign or poll the payload.</p>
                    {payload.qr ? <img src={payload.qr} alt="Xaman SetRegularKey QR" className="rounded-lg bg-white p-2" width={180} height={180} /> : null}
                    <div className="text-xs break-all text-cyan-200/80">{payload.url}</div>
                    <button type="button" onClick={() => copyPayload(member.id, payload.url)} className="text-sm text-cyan-300">
                      {copiedLink === member.id ? 'Copied' : 'Copy link'}
                    </button>
                  </div>
                ) : null}
              </div>
            );
          })}
          {onboardingLoaded && members.length === 0 && <div className="text-cyan-200/60">No public accounts yet.</div>}
        </div>
      </div>
    </div>
  );
}
