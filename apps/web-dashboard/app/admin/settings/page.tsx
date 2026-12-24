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
  const [catalog, setCatalog] = useState<{ token: string; tradable: boolean; enabled: boolean; reason: string }[]>([]);
  const [prices, setPrices] = useState<Record<string, any>>({});
  const [searching, setSearching] = useState(false);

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


  function applyCatalog(d: any) {
    const rows = Array.isArray(d?.catalog) ? d.catalog : [];
    setCatalog(rows);
    setNames(Array.isArray(d?.tokens) ? d.tokens : rows.filter((r: any) => r.enabled).map((r: any) => r.token));
    const blocked = Array.isArray(d?.blocked) ? d.blocked : [];
    if (blocked.length) setMsg(blocked.map((b: any) => b.token + ': ' + b.reason).join(' '));
  }

  async function searchNames() {
    setSearching(true);
    setMsg('');
    try {
      const res = await fetch('/api/v1/trading/universe', { headers: { authorization: 'Bearer ' + token() } });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Search failed');
      applyCatalog(data);
      const ready = (data.catalog || []).filter((r: any) => r.tradable).length;
      const blocked = (data.catalog || []).filter((r: any) => !r.tradable).length;
      setMsg(ready + ' can be traded. ' + blocked + ' cannot, and the reason is on the row.');
    } catch (e: any) {
      setMsg(e.message || 'Search failed');
    } finally {
      setSearching(false);
    }
  }

  async function saveNames(next: string[]) {
    setSaving(true);
    try {
      const res = await fetch('/api/v1/trading/universe', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', authorization: 'Bearer ' + token() },
        body: JSON.stringify({ tokens: next }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Name list was not saved');
      applyCatalog(data);
      if (!data.blocked?.length) {
        setMsg('On names sent to the bot');
        setTimeout(() => setMsg(''), 2000);
      }
    } catch (e: any) {
      setMsg(e.message || 'Name list failed');
    } finally {
      setSaving(false);
    }
  }

  useEffect(() => { searchNames(); }, []);

  useEffect(() => {
    let stop = false;
    const load = () => {
      fetch('/api/v1/trading/prices', { headers: { authorization: 'Bearer ' + token() } })
        .then(r => r.ok ? r.json() : null)
        .then(d => {
          if (stop || !d?.rows) return;
          const next: Record<string, any> = {};
          for (const row of d.rows) next[row.token] = row;
          setPrices(next);
        })
        .catch(() => {});
    };
    load();
    const id = setInterval(load, 60000);
    return () => { stop = true; clearInterval(id); };
  }, []);

  async function saveAll(form: HTMLFormElement) {
    const read = (name: string) => Number((form.elements.namedItem(name) as HTMLInputElement | null)?.value);
    const checked = (name: string) => (form.elements.namedItem(name) as HTMLInputElement | null)?.checked ?? false;
    const partial = {
      goalXrp: read('goalXrp'),
      riskLevel: read('riskLevel'),
      dailyLossLimitXrp: read('dailyLossLimitXrp'),
      intervalMin: read('intervalMin'),
      sweepPct: read('sweepPct'),
      floorXrp: read('floorXrp'),
      maxDrawdownPct: read('maxDrawdownPct'),
      minVolumePace: read('minVolumePace'),
      min24hMove: read('min24hMove'),
      minPoolXrp: read('minPoolXrp'),
      maxHoldings: read('maxHoldings'),
      cooldownHours: read('cooldownHours'),
      notificationsEnabled: checked('notificationsEnabled'),
      soundEnabled: checked('soundEnabled'),
    };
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
      const told = await fetch('/api/v1/trading/agreement', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', authorization: 'Bearer ' + token() },
        body: JSON.stringify({
          action: 'tell',
          mode: 'auto',
          riskLevel: partial.riskLevel,
          intervalMin: partial.intervalMin,
          minPoolXrp: partial.minPoolXrp,
          maxHoldings: partial.maxHoldings,
          cooldownHours: partial.cooldownHours,
          rules: {
            min24hMove: partial.min24hMove,
            minVolumePace: partial.minVolumePace,
            maxSpreadPct: data.maxSpreadPct ?? 2.5,
          },
        }),
      });
      setPrefs(data);
      sendPlayback({ ...partial, cooldownHours: partial.cooldownHours, rules: { min24hMove: partial.min24hMove, minVolumePace: partial.minVolumePace, maxSpreadPct: data.maxSpreadPct ?? 2.5 } });
      notifySetting('cooldownHours', prefs?.cooldownHours ?? 0, partial.cooldownHours);
      await fetch('/api/v1/trading/prepare', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', authorization: 'Bearer ' + token() },
        body: JSON.stringify({
          type: 'command',
          action: 'cooldown_hours',
          value: partial.cooldownHours,
          payload: { cooldownHours: partial.cooldownHours, note: 'Wait this many hours after a sell before buying that name again. 0 means no wait.' },
        }),
      });
      setMsg(told.ok ? 'Saved and sent to the bot' : 'Saved. The bot did not take the update.');
      setTimeout(() => setMsg(''), 2500);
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
          <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); saveAll(e.currentTarget); }}>
            <div className="bg-black/30 border border-cyan-900/40 rounded-2xl p-5 space-y-4">
              <div className="text-lg text-cyan-100 font-medium">Trading</div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="text-sm text-cyan-200">Goal (XRP / 30d)</label>
                  <input name="goalXrp" type="number" defaultValue={prefs.goalXrp ?? 20}
                    className="w-full bg-slate-800 border border-cyan-700 rounded-lg px-3 py-2 text-base mt-1" />
                </div>
                <div>
                  <label className="text-sm text-cyan-200">Risk Level (1–5)</label>
                  <input name="riskLevel" type="number" min={1} max={5} defaultValue={prefs.riskLevel ?? 3}
                    className="w-full bg-slate-800 border border-cyan-700 rounded-lg px-3 py-2 text-base mt-1" />
                </div>
                <div>
                  <label className="text-sm text-cyan-200">Daily loss limit (XRP)</label>
                  <input name="dailyLossLimitXrp" type="number" defaultValue={prefs.dailyLossLimitXrp ?? 8}
                    className="w-full bg-slate-800 border border-cyan-700 rounded-lg px-3 py-2 text-base mt-1" />
                </div>
                <div>
                  <label className="text-sm text-cyan-200">Scan interval (minutes)</label>
                  <select name="intervalMin" defaultValue={prefs.intervalMin ?? 30}
                    className="w-full bg-slate-800 border border-cyan-700 rounded-lg px-3 py-2 text-base mt-1">
                    <option value={15}>15</option>
                    <option value={30}>30</option>
                    <option value={60}>60</option>
                    <option value={240}>240</option>
                  </select>
                </div>
                <div>
                  <label className="text-sm text-cyan-200">Cooldown after a sell (hours)</label>
                  <select name="cooldownHours" defaultValue={prefs.cooldownHours ?? 0}
                    className="w-full bg-slate-800 border border-cyan-700 rounded-lg px-3 py-2 text-base mt-1">
                    <option value={0}>0</option>
                    <option value={3}>3</option>
                    <option value={6}>6</option>
                    <option value={12}>12</option>
                    <option value={24}>24</option>
                  </select>
                </div>
              </div>
            </div>

            <div className="bg-black/30 border border-cyan-900/40 rounded-2xl p-5 space-y-4">
              <div className="text-lg text-cyan-100 font-medium">Sweep</div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="text-sm text-cyan-200">Sweep % of excess</label>
                  <input name="sweepPct" type="number" min={0} max={100} defaultValue={prefs.sweepPct ?? 50}
                    className="w-full bg-slate-800 border border-cyan-700 rounded-lg px-3 py-2 text-base mt-1" />
                </div>
                <div>
                  <label className="text-sm text-cyan-200">Floor (XRP kept)</label>
                  <input name="floorXrp" type="number" min={0} defaultValue={prefs.floorXrp ?? 1000}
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
                  <input name="maxDrawdownPct" type="number" min={0} max={50} defaultValue={prefs.maxDrawdownPct ?? 12}
                    className="w-full bg-slate-800 border border-cyan-700 rounded-lg px-3 py-2 text-base mt-1" />
                </div>
                <div>
                  <label className="text-sm text-cyan-200">Min volume pace</label>
                  <input name="minVolumePace" type="number" step="0.1" min={0} defaultValue={prefs.minVolumePace ?? 1.0}
                    className="w-full bg-slate-800 border border-cyan-700 rounded-lg px-3 py-2 text-base mt-1" />
                </div>
                <div>
                  <label className="text-sm text-cyan-200">Min 24h move %</label>
                  <input name="min24hMove" type="number" min={-50} max={100} defaultValue={prefs.min24hMove ?? 3}
                    className="w-full bg-slate-800 border border-cyan-700 rounded-lg px-3 py-2 text-base mt-1" />
                </div>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-[1fr_1fr_auto] gap-4 items-end">
                <div>
                  <label className="text-sm text-cyan-200">Min pool (XRP)</label>
                  <input name="minPoolXrp" type="number" min={0} step={1000} defaultValue={prefs.minPoolXrp ?? 10000}
                    className="w-full bg-slate-800 border border-cyan-700 rounded-lg px-3 py-2 text-base mt-1" />
                </div>
                <div>
                  <label className="text-sm text-cyan-200">Holdings</label>
                  <input name="maxHoldings" type="number" min={1} max={12} step={1} defaultValue={prefs.maxHoldings ?? 4}
                    className="w-full bg-slate-800 border border-cyan-700 rounded-lg px-3 py-2 text-base mt-1" />
                </div>
                <button type="submit" disabled={saving} className="rounded-lg px-5 py-2 text-base font-medium bg-cyan-400 text-slate-950 disabled:opacity-50">
                  {saving ? 'Saving…' : 'Save'}
                </button>
              </div>
              {msg && <div className="text-sm text-cyan-300">{msg}</div>}
              <div className="text-sm text-cyan-200/60">Auto buys until this many assets are open, then sells each one on its own stop and target. 1 to 12. Save writes every setting and tells the bot.</div>
            </div>

            

            <div className="bg-black/30 border border-cyan-900/40 rounded-2xl p-5 space-y-3">
              <div className="flex items-center justify-between">
                <div className="text-lg text-cyan-100 font-medium">Names</div>
                <button type="button" onClick={searchNames} disabled={searching} className="rounded-lg px-4 py-2 text-sm bg-cyan-500 text-white disabled:opacity-50">{searching ? 'Searching…' : 'Search'}</button>
              </div>
              <div className="text-sm text-cyan-200/60">Every name is priced here. On can be bought. Open line means it looks worth buying, but Xaman has no trust line yet.</div>
              {catalog.length === 0 && <div className="text-sm text-cyan-200/60">Search checks the wallet and the last scan.</div>}
              <div>
                {[...catalog].sort((a, b) => Number(!!prices[b.token]?.suggest) - Number(!!prices[a.token]?.suggest) || Number(b.tradable) - Number(a.tradable) || a.token.localeCompare(b.token)).map(row => {
                  const quote = prices[row.token];
                  const suggest = !!quote?.suggest && !row.tradable;
                  return (
                  <div key={row.token} className="flex items-center justify-between gap-3 py-3 border-b border-cyan-900/40">
                    <div>
                      <div className="text-base text-white">{row.token}</div>
                      <div className={suggest ? 'text-sm text-amber-300' : row.tradable ? 'text-sm text-emerald-400' : 'text-sm text-cyan-200/70'}>{quote?.price || row.reason}</div>
                      {suggest && <div className="text-sm text-amber-300">{quote.reason}</div>}
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        if (!row.tradable) { setMsg(quote?.reason || row.token + ': ' + row.reason); return; }
                        saveNames(row.enabled ? names.filter(n => n !== row.token) : [...names, row.token]);
                      }}
                      className={row.enabled ? 'rounded-lg px-4 py-2 text-sm bg-cyan-500 text-white' : suggest ? 'rounded-lg px-4 py-2 text-sm bg-amber-400 text-slate-950' : 'rounded-lg px-4 py-2 text-sm bg-slate-700 text-cyan-100'}
                    >{row.tradable ? (row.enabled ? 'On' : 'Off') : suggest ? 'Open line' : 'Why not'}</button>
                  </div>
                  );
                })}
              </div>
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
                <input name="notificationsEnabled" type="checkbox" defaultChecked={!!prefs.notificationsEnabled} />
                Browser notifications
              </label>
              <label className="flex items-center gap-2 text-sm">
                <input name="soundEnabled" type="checkbox" defaultChecked={prefs.soundEnabled !== false} />
                Sound chime
              </label>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
