'use client';

import { useState } from 'react';
import { AppHeader } from '@/components/app-header';

export default function AdminProfilePage() {
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [msg, setMsg] = useState('');
  const [err, setErr] = useState('');
  const [saving, setSaving] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setMsg('');
    setErr('');
    if (newPassword !== confirm) {
      setErr('New passwords do not match');
      return;
    }
    setSaving(true);
    try {
      const res = await fetch('/api/v1/user/password', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          authorization: 'Bearer ' + (localStorage.getItem('adminToken') || ''),
        },
        body: JSON.stringify({ currentPassword, newPassword }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed');
      setMsg('Password updated. Use it on the next login.');
      setCurrentPassword('');
      setNewPassword('');
      setConfirm('');
    } catch (e: any) {
      setErr(e.message || 'Failed');
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="min-h-screen text-white">
      <AppHeader subtitle="ADMIN PORTAL" active="admin" />
      <div className="max-w-md mx-auto px-4 py-8">
        <h1 className="text-2xl font-semibold mb-6">Profile</h1>
        <form onSubmit={submit} className="bg-black/30 border border-cyan-900/40 rounded-2xl p-5 space-y-4">
          <div>
            <label className="text-xs text-cyan-300/70">Current password</label>
            <input type="password" value={currentPassword} onChange={(e) => setCurrentPassword(e.target.value)}
              className="w-full bg-black/40 border border-cyan-800 rounded px-+2 py-2 mt-1" required />
          </div>
          <div>
            <label className="text-xs text-cyan-300/70">New password (8+ characters)</label>
            <input type="password" value={newPassword} onChange={(e) => setNewPassword(e.target.value)}
              className="w-full bg-black/40 border border-cyan-800 rounded px-2 py-2 mt-1" required minLength={8} />
          </div>
          <div>
            <label className="text-xs text-cyan-300/70">Confirm new password</label>
            <input type="password" value={confirm} onChange={(e) => setConfirm(e.target.value)}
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
