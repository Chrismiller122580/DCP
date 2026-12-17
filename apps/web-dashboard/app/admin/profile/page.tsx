'use client';

import { notifySetting } from '@/lib/notifySetting';
import { sendPlayback } from '@/lib/playback';

import { useEffect, useState } from 'react';
import { AppHeader } from '@/components/app-header';

export default function AdminProfilePage() {
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [msg, setMsg] = useState('');
  const [err, setErr] = useState('');
  const [saving, setSaving] = useState(false);

  const [keyAddress, setKeyAddress] = useState<string | null>(null);
  const [keyMsg, setKeyMsg] = useState('');
  const [keyErr, setKeyErr] = useState('');
  const [generating, setGenerating] = useState(false);

  const token = () => (typeof window !== 'undefined' ? localStorage.getItem('adminToken') || 'temp-admin-token' : 'temp-admin-token');

  useEffect(() => {
    fetch('/api/v1/trading/signer/setup', { headers: { authorization: 'Bearer ' + token() } })
      .then(r => r.ok ? r.json() : null)
      .then(d => { if (d?.address) setKeyAddress(d.address); })
      .catch(() => {});
  }, []);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setMsg('');
    setErr('');
    if (newPassword !== confirmPassword) {
      setErr('New passwords do not match');
      return;
    }
    setSaving(true);
    try {
      const res = await fetch('/api/v1/user/password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', authorization: 'Bearer ' + token() },
        body: JSON.stringify({ currentPassword, newPassword }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed');
      setMsg('Password updated. Use it on the next login.');
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
    } catch (e: any) {
      setErr(e.message || 'Failed');
    } finally {
      setSaving(false);
    }
  }

  async function generateKey() {
    if (!window.confirm('Generate a new trading key? The old one will be replaced.')) return;
    setGenerating(true);
    setKeyMsg('');
    setKeyErr('');
    try {
      const res = await fetch('/api/v1/trading/signer/setup', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', authorization: 'Bearer ' + token() },
        body: JSON.stringify({ confirm: 'GENERATE_TRADING_KEY' }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed');
      setKeyAddress(data.address);
      setKeyMsg('Key generated. Set this address as the RegularKey in Xaman.'); notifySetting('trading_key', null, data.address || 'generated');
      sendPlayback({ tradingKey: data.address });
    } catch (e: any) {
      setKeyErr(e.message || 'Failed');
    } finally {
      setGenerating(false);
    }
  }

  function copyAddress() {
    if (keyAddress) navigator.clipboard.writeText(keyAddress);
  }

  return (
    <div className="min-h-screen text-white">
      <AppHeader subtitle="ADMIN PORTAL" active="admin" />
      <div className="max-w-md mx-auto px-4 py-8 space-y-6">
        <h1 className="text-2xl font-semibold">Profile</h1>

        <div className="bg-black/30 border border-cyan-900/40 rounded-2xl p-5 space-y-4">
          <div className="text-lg text-cyan-100 font-medium">Trading key</div>
          {keyAddress ? (
            <div className="bg-slate-800 rounded-lg p-3 text-sm break-all text-cyan-100">{keyAddress}</div>
          ) : (
            <div className="text-base text-cyan-200/50">No key yet</div>
          )}
          <div className="flex flex-wrap gap-2">
            <button type="button" onClick={async () => {
              setKeyMsg(''); setKeyErr('');
              const res = await fetch('/api/v1/trading/signer/setup', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json', authorization: 'Bearer ' + token() },
                body: JSON.stringify({ action: 'authorize' }),
              });
              const data = await res.json();
              if (!res.ok) { setKeyErr(data.error || 'Failed'); return; }
              setKeyMsg('Key authorized. Auto mode can sign inside the rules.'); notifySetting('trading_key_auth', null, keyAddress);
              sendPlayback({ tradingKeyAuthorized: true });
            }} className="rounded-lg px-4 py-2 text-base font-medium bg-cyan-500 text-white">Authorize</button>
            <button type="button" onClick={generateKey} disabled={generating}
              className="rounded-lg px-4 py-2 text-base font-medium bg-slate-700 text-cyan-100 disabled:opacity-50">
              {generating ? 'Generating…' : 'Generate'}
            </button>
            {keyAddress && (
              <button type="button" onClick={copyAddress} className="rounded-lg px-4 py-2 text-base text-cyan-400 border border-cyan-700">Copy</button>
            )}
          </div>
          {keyErr && <div className="text-sm text-red-400">{keyErr}</div>}
          {keyMsg && <div className="text-sm text-cyan-300">{keyMsg}</div>}
          <div className="text-sm text-cyan-200/60">In Xaman: trading wallet → Settings → Regular Key → paste this address.</div>
        </div>

        <form onSubmit={submit} className="bg-black/30 border border-cyan-900/40 rounded-2xl p-5 space-y-4">
          <div className="text-lg text-cyan-100 font-medium">Change password</div>
          <div>
            <label className="text-xs text-cyan-300/70">Current password</label>
            <input type="password" value={currentPassword} onChange={(e) => setCurrentPassword(e.target.value)}
              className="w-full bg-black/40 border border-cyan-800 rounded px-2 py-2 mt-1" required />
          </div>
          <div>
            <label className="text-xs text-cyan-300/70">New password (8+ characters)</label>
            <input type="password" value={newPassword} onChange={(e) => setNewPassword(e.target.value)}
              className="w-full bg-black/40 border border-cyan-800 rounded px-2 py-2 mt-1" required minLength={8} />
          </div>
          <div>
            <label className="text-xs text-cyan-300/70">Confirm new password</label>
            <input type="password" value={confirmPassword} onChange={(e) => setConfirmPassword(e.target.value)}
              className="w-full bg-black/40 border border-cyan-800 rounded px-2 py-2 mt-1" required minLength={8} />
          </div>
          {err && <div className="text-xs text-red-400">{err}</div>}
          {msg && <div className="text-xs text-cyan-300">{msg}</div>}
          <button type="submit" disabled={saving}
            className="rounded-full px-4 py-2.5 text-sm font-medium bg-gradient-to-r from-cyan-500 to-teal-400 text-white disabled:opacity-50">
            {saving ? 'Saving…' : 'Change password'}
          </button>
        </form>
      </div>
    </div>
  );
}
