'use client';

import { notifySetting } from '@/lib/notifySetting';
import { sendPlayback } from '@/lib/playback';

import { useEffect, useState } from 'react';
import { AppHeader } from '@/components/app-header';

export default function AdminSettingsPage() {
  const [prefs, setPrefs] = useState<any>(null);
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState('');
  const [loading, setLoading] = useState(true);
  const [connections, setConnections] = useState<any[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [names, setNames] = useState<string[]>([]);
  const [nameDraft, setNameDraft] = useState('');

  const token = () => (typeof window !== 'undefined' ? localStorage.getItem('adminToken') || 'temp-admin-token' : 'temp-admin-token');

  useEffect(() => {
    fetch('/api/v1/admin/connections', { headers: { authorization: 'Bearer ' + token() } })
      .then(r => r.ok ? r.json() : null)
      .then(d => { if (d?.connections) setConnections(d.connections); })
      .catch(() => {});
  }, []);

  useEffect(() => {
    fetch('/api/v1/user/preferences', { headers: { authorization: 'Bearer ' + token() } })
      .then(async r => {
        if (!r.ok) throw new Error('Failed to load (' + r.status + ')');
        return r.json();
      })
      .then(setPrefs)
      .catch(e => setError(e.message || 'Failed'))
      .finally(() => setLoading(false));
  }, []);


  async function saveNames(next: string[]) {
    const unique = [...new Set(next.map(n => n.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 12)).filter(Boolean))].slice(0, 40);
    setNames(unique);
    setSaving(true);
    try {
      const res = await fetch('/api/v1/trading/universe', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', authorization: 'Bearer ' + token() },
        body: JSON.stringify({ tokens: unique }),
      });
      if (!res.ok) throw new Error('Name list was not saved');
      setMsg('Names sent to the bot');
      setTimeout(() => setMsg(''), 2000);
    } catch (e: any) {
      setMsg(e.message || 'Name list failed');
    } finally {
      setSaving(false);
    }
  }

  useEffect(() => {
    fetch('/api/v1/trading/universe', { headers: { authorization: 'Bearer ' + token() } })
      .then(r => r.ok ? r.json() : null)
      .then(d => {
        if (!d || !Array.isArray(d.tokens)) return;
        setNames(d.tokens);
        if (!d.saved) {
          fetch('/api/v1/trading/universe', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', authorization: 'Bearer ' + token() },
            body: JSON.stringify({ tokens: d.tokens }),
          }).catch(() => {});
        }
      })
      .catch(() => {});
  }, []);

  async function save(partial: any) {
    setSaving(true);
    setMsg('');
    try {
      const res = await fetch('/api/v1/user/preferences', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', authorization: 'Bearer ' + token() },
        body: JSON.stringify(partial),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Save failed');
      setPrefs(data);
      setMsg('Saved');
      notifySetting('preferences', prefs, data);
      sendPlayback(partial);
      setTimeout(() => setMsg(''), 2000);
    } catch (e: any) {
      setMsg(e.message || 'Save failed');
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="min-h-screen text-white">
      <AppHeader subtitle="ADMIN PORTAL" active="admin" />
      <div className="max-w-3xl mx-auto px-4 sm:px-6 py-8">
        <h1 className="text-2xl font-semibold mb-6">Settings</h1>

        {loading && <div className="text-cyan-300 text-sm">Loading…</div>}
        {error && <div className="text-red-400 text-sm mb-4">{error}</div>}

        {prefs && (
          <div className="space-y-4">
            <div className="bg-black/30 border border-cyan-900/40 rounded-2xl p-5 space-y-4">
              <div className="text-lg text-cyan-100 font-medium">Trading</div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="text-sm text-cyan-200">Goal (XRP / 30d)</label>
                  <input type="number" defaultValue={prefs.goalXrp ?? 20} onBlur={(e) => save({ goalXrp: Number(e.target.value) })}
                    className="w-full bg-slate-800 border border-cyan-700 rounded-lg px-3 py-2 text-base mt-1" />
                </div>
                <div>
                  <label className="text-sm text-cyan-200">Risk Level (1–5)</label>
                  <input type="number" min={1} max={5} defaultValue={prefs.riskLevel ?? 3} onBlur={(e) => save({ riskLevel: Number(e.target.value) })}
                    className="w-full bg-slate-800 border border-cyan-700 rounded-lg px-3 py-2 text-base mt-1" />
                </div>
                <div>
                  <label className="text-sm text-cyan-200">Daily loss limit (XRP)</label>
                  <input type="number" defaultValue={prefs.dailyLossLimitXrp ?? 8} onBlur={(e) => save({ dailyLossLimitXrp: Number(e.target.value) })}
                    className="w-full bg-slate-800 border border-cyan-700 rounded-lg px-3 py-2 text-base mt-1" />
                </div>
                <div>
                  <label className="text-sm text-cyan-200">Scan interval (minutes)</label>
                  <select defaultValue={prefs.intervalMin ?? 30} onChange={(e) => save({ intervalMin: Number(e.target.value) })}
                    className="w-full bg-slate-800 border border-cyan-700 rounded-lg px-3 py-2 text-base mt-1">
                    <option value={15}>15</option>
                    <option value={30}>30</option>
                    <option value={60}>60</option>
                    <option value={240}>240</option>
                  </select>
                </div>
              </div>
            </div>

            <div className="bg-black/30 border border-cyan-900/40 rounded-2xl p-5 space-y-4">
              <div className="text-lg text-cyan-100 font-medium">Sweep</div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="text-sm text-cyan-200">Sweep % of excess</label>
                  <input type="number" min={0} max={100} defaultValue={prefs.sweepPct ?? 50} onBlur={(e) => save({ sweepPct: Number(e.target.value) })}
                    className="w-full bg-slate-800 border border-cyan-700 rounded-lg px-3 py-2 text-base mt-1" />
                </div>
                <div>
                  <label className="text-sm text-cyan-200">Floor (XRP kept)</label>
                  <input type="number" min={0} defaultValue={prefs.floorXrp ?? 1000} onBlur={(e) => save({ floorXrp: Number(e.target.value) })}
                    className="w-full bg-slate-800 border border-cyan-700 rounded-lg px-3 py-2 text-base mt-1" />
                </div>
              </div>
              <div className="text-xs text-cyan-200/50">Sweeps run daily at 14:00 ET. 0% keeps all; 100% sweeps everything above the floor.</div>
            </div>

            


            
            <div className="bg-black/30 border border-cyan-900/40 rounded-2xl p-5 space-y-4">
              <div className="text-lg text-cyan-100 font-medium">Entry rules</div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div>
                  <label className="text-sm text-cyan-200">Max drawdown %</label>
                  <input type="number" min={0} max={50} defaultValue={prefs.maxDrawdownPct ?? 12} onBlur={(e) => save({ maxDrawdownPct: Number(e.target.value) })}
                    className="w-full bg-slate-800 border border-cyan-700 rounded-lg px-3 py-2 text-base mt-1" />
                </div>
                <div>
                  <label className="text-sm text-cyan-200">Min volume pace</label>
                  <input type="number" step="0.1" min={0} defaultValue={prefs.minVolumePace ?? 1.0} onBlur={(e) => save({ minVolumePace: Number(e.target.value) })}
                    className="w-full bg-slate-800 border border-cyan-700 rounded-lg px-3 py-2 text-base mt-1" />
                </div>
                <div>
                  <label className="text-sm text-cyan-200">Min 24h move %</label>
                  <input type="number" min={-50} max={100} defaultValue={prefs.min24hMove ?? 3} onBlur={(e) => save({ min24hMove: Number(e.target.value) })}
                    className="w-full bg-slate-800 border border-cyan-700 rounded-lg px-3 py-2 text-base mt-1" />
                </div>
              </div>
              <div className="text-sm text-cyan-200/60">Desk evaluates scans against these. Bot only executes.</div>
            </div>

            

            <div className="bg-black/30 border border-cyan-900/40 rounded-2xl p-5 space-y-3">
              <div className="text-lg text-cyan-100 font-medium">Names</div>
              <div className="flex flex-wrap gap-2">
                {names.map(n => (
                  <button key={n} type="button" onClick={() => saveNames(names.filter(x => x !== n))} className="rounded-lg border border-cyan-900 bg-slate-900 px-2 py-1 text-sm text-cyan-100">{n} ×</button>
                ))}
              </div>
              <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); const n = nameDraft.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 12); if (!n || names.includes(n)) return; saveNames([...names, n]); setNameDraft(''); }}>
                <input value={nameDraft} onChange={(e) => setNameDraft(e.target.value)} placeholder="Add a name" className="flex-1 bg-slate-800 border border-cyan-700 rounded-lg px-3 py-2 text-base" />
                <button type="submit" className="rounded-lg px-4 py-2 text-sm bg-slate-700 text-cyan-100">Add</button>
              </form>
              <div className="text-sm text-cyan-200/60">These are the names the bot scans. A buy still needs a trust line.</div>
            </div>

            <div className="bg-black/30 border border-cyan-900/40 rounded-2xl p-5 space-y-3">
              <div className="text-lg text-cyan-100 font-medium">Connections</div>
              {connections.length === 0 && <div className="text-sm text-cyan-200/60">Checking…</div>}
              {connections.map((conn, i) => (
                <div key={i} className="flex justify-between items-center py-2 border-b border-cyan-900/30">
                  <span className="text-cyan-100">{conn.name}</span>
                  <span className={conn.connected ? 'text-emerald-400' : 'text-red-400'}>
                    {conn.connected ? 'Connected' : 'Not set'}
                  </span>
                </div>
              ))}
            </div>

            <div className="bg-black/30 border border-cyan-900/40 rounded-2xl p-5 space-y-3">
              <div className="text-lg text-cyan-100 font-medium">Alerts</div>
              <label className="flex items-center gap-2 text-sm">
                <input type="checkbox" checked={!!prefs.notificationsEnabled} onChange={(e) => save({ notificationsEnabled: e.target.checked })} />
                Browser notifications
              </label>
              <label className="flex items-center gap-2 text-sm">
                <input type="checkbox" checked={prefs.soundEnabled !== false} onChange={(e) => save({ soundEnabled: e.target.checked })} />
                Sound chime
              </label>
            </div>

            {msg && <div className="text-sm text-cyan-300">{msg}</div>}
            {saving && <div className="text-xs text-cyan-200/50">Saving…</div>}
          </div>
        )}
      </div>
    </div>
  );
}
