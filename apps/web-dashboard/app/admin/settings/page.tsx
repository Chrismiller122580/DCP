'use client';

import { useEffect, useState } from 'react';
import { AppHeader } from '@/components/app-header';

export default function AdminSettingsPage() {
  const [prefs, setPrefs] = useState<any>(null);
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState('');

  useEffect(() => {
    fetch('/api/v1/user/preferences', {
      headers: { 'authorization': 'Bearer ' + (typeof window !== 'undefined' ? localStorage.getItem('adminToken') || '' : '') },
    })
      .then(r => r.ok ? r.json() : null)
      .then(setPrefs)
      .catch(() => {});
  }, []);

  async function save(partial: any) {
    setSaving(true);
    setMsg('');
    try {
      const res = await fetch('/api/v1/user/preferences', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'authorization': 'Bearer ' + (typeof window !== 'undefined' ? localStorage.getItem('adminToken') || '' : '') },
        body: JSON.stringify(partial),
      });
      const data = await res.json();
      setPrefs(data);
      setMsg('Saved');
    } catch {
      setMsg('Save failed');
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="min-h-screen text-white">
      <AppHeader subtitle="ADMIN PORTAL" active="admin" />
      <div className="max-w-3xl mx-auto px-6 py-8">
        <h1 className="text-2xl font-semibold mb-6">Settings</h1>
        {prefs && (
          <div className="bg-black/30 border border-cyan-900/40 rounded-2xl p-5 space-y-4">
            <div>
              <label className="text-xs text-cyan-300/70">Goal (XRP / 30d)</label>
              <input type="number" defaultValue={prefs.goalXrp} onBlur={(e) => save({ goalXrp: Number(e.target.value) })}
                className="w-full bg-black/40 border border-cyan-800 rounded px-2 py-1 mt-1" />
            </div>
            <div>
              <label className="text-xs text-cyan-300/70">Risk Level (1-5)</label>
              <input type="number" min={1} max={5} defaultValue={prefs.riskLevel} onBlur={(e) => save({ riskLevel: Number(e.target.value) })}
                className="w-full bg-black/40 border border-cyan-800 rounded px-2 py-1 mt-1" />
            </div>
            <div>
              <label className="text-xs text-cyan-300/70">Daily loss limit (XRP)</label>
              <input type="number" defaultValue={prefs.dailyLossLimitXrp} onBlur={(e) => save({ dailyLossLimitXrp: Number(e.target.value) })}
                className="w-full bg-black/40 border border-cyan-800 rounded px-2 py-1 mt-1" />
            </div>
            <div>
              <label className="text-xs text-cyan-300/70">Scan interval (minutes)</label>
              <select defaultValue={prefs.intervalMin} onChange={(e) => save({ intervalMin: Number(e.target.value) })}
                className="w-full bg-black/40 border border-cyan-800 rounded px-2 py-1 mt-1">
                <option value={15}>15</option><option value={30}>30</option><option value={60}>60</option><option value={240}>240</option>
              </select>
            </div>
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" checked={!!prefs.notificationsEnabled} onChange={(e) => save({ notificationsEnabled: e.target.checked })} />
              Notifications
            </label>
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" checked={prefs.soundEnabled !== false} onChange={(e) => save({ soundEnabled: e.target.checked })} />
              Sound
            </label>
            {msg && <div className="text-xs text-cyan-300">{msg}</div>}
            {saving && <div className="text-xs text-cyan-200/50">Saving…</div>}
          </div>
        )}
      </div>
    </div>
  );
}
