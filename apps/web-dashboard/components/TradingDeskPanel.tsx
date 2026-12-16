'use client';

import { useEffect, useState, useRef } from 'react';

const WALLET = 'rNBYkS1ZHSekLLoFHGAvbTtgAaXXi9Fm71';
const PREF_KEY = 'dcp-trading-prefs';

function loadPrefs() {
  if (typeof window === 'undefined') return { notificationsEnabled: false };
  try {
    const raw = localStorage.getItem(PREF_KEY);
    return raw ? JSON.parse(raw) : { notificationsEnabled: false };
  } catch {
    return { notificationsEnabled: false };
  }
}

function savePrefs(p: any) {
  try { localStorage.setItem(PREF_KEY, JSON.stringify(p)); } catch {}
}

export function TradingDeskPanel() {
  const [goal, setGoal] = useState(20);
  const [riskLevel, setRiskLevel] = useState(3);
  const [intervalMin, setIntervalMin] = useState(30);
  const [mode, setMode] = useState<'auto' | 'exits' | 'paused'>('auto');
  const [sweepPct, setSweepPct] = useState(50);
  const [floorXrp, setFloorXrp] = useState(1000);
  const [sweepLocked, setSweepLocked] = useState(false);
  const [floorLocked, setFloorLocked] = useState(false);
  const [dailyLossLimit, setDailyLossLimit] = useState(8);
  const [status, setStatus] = useState<any>(null);
  const [signLink, setSignLink] = useState<any>(null);
  const [preparing, setPreparing] = useState(false);
  const [showWallet, setShowWallet] = useState(false);
  const [copied, setCopied] = useState(false);
  const [positions, setPositions] = useState<any[]>([]);
  const [recentTx, setRecentTx] = useState<any[]>([]);
  const [scanReasons, setScanReasons] = useState<any[]>([]);
  const [showAllScans, setShowAllScans] = useState(false);
  const [events, setEvents] = useState<string[]>(['Panel loaded']);
  const [lastAction, setLastAction] = useState<string>('');
  const [expirySec, setExpirySec] = useState<number | null>(null);
  const [notifEnabled, setNotifEnabled] = useState(false);
  const [goalLocked, setGoalLocked] = useState(false);
  const [riskLocked, setRiskLocked] = useState(false);
  const lastSignUrl = useRef<string | null>(null);

  const [open, setOpen] = useState({
    controls: true,
    scan: false,
    holdings: true,
    tx: false,
    events: false,
  });

  const riskLabels = ['', 'Preserve', 'Low', 'Balanced', 'High', 'Aggressive'];

  useEffect(() => {
    const apply = (p: any) => {
      if (p.goalXrp != null) setGoal(p.goalXrp);
      if (p.riskLevel != null) setRiskLevel(p.riskLevel);
      if (p.intervalMin != null) setIntervalMin(p.intervalMin);
      if (p.dailyLossLimitXrp != null) setDailyLossLimit(p.dailyLossLimitXrp);
      if (p.notificationsEnabled && 'Notification' in window && Notification.permission === 'granted') {
        setNotifEnabled(true);
      }
      if (typeof p.goalLocked === 'boolean') setGoalLocked(p.goalLocked);
      if (typeof p.riskLocked === 'boolean') setRiskLocked(p.riskLocked);
      if (p.sweepPct != null) setSweepPct(p.sweepPct);
      if (p.floorXrp != null) setFloorXrp(p.floorXrp);
      if (typeof p.sweepLocked === 'boolean') setSweepLocked(p.sweepLocked);
      if (typeof p.floorLocked === 'boolean') setFloorLocked(p.floorLocked);
      savePrefs(p);
    };

    const local = loadPrefs();
    apply(local);

    fetch('/api/v1/user/preferences', {
      headers: { 'authorization': 'Bearer ' + (typeof window !== 'undefined' ? localStorage.getItem('adminToken') || '' : '') },
    })
      .then(r => r.ok ? r.json() : null)
      .then(server => { if (server) apply(server); })
      .catch(() => {});
  }, []);

  const playChime = () => {
    try {
      const ctx = new (window.AudioContext || (window as any).webkitAudioContext)();
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.frequency.value = 880;
      gain.gain.setValueAtTime(0.15, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.01, ctx.currentTime + 0.4);
      osc.start();
      osc.stop(ctx.currentTime + 0.4);
    } catch {}
  };

  const notify = (title: string, body: string) => {
    playChime();
    if (notifEnabled && 'Notification' in window && Notification.permission === 'granted') {
      new Notification(title, { body, icon: '/brand/cropped-dcp-icon-192x192.png' });
    }
  };

  const saveToServer = (partial: any) => {
    fetch('/api/v1/user/preferences', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'authorization': 'Bearer ' + (typeof window !== 'undefined' ? localStorage.getItem('adminToken') || '' : '') },
      body: JSON.stringify(partial),
    }).catch(() => {});
  };

  const enableNotifs = async () => {
    if (!('Notification' in window)) return;
    const perm = await Notification.requestPermission();
    const enabled = perm === 'granted';
    setNotifEnabled(enabled);
    const p = { ...loadPrefs(), notificationsEnabled: enabled };
    savePrefs(p);
    saveToServer({ notificationsEnabled: enabled });
    if (enabled) notify('DCP Trading Desk', 'Notifications enabled');
  };

  useEffect(() => {
    const load = async () => {
      const s = await fetch('/api/v1/trading/status', {
        headers: { 'authorization': 'Bearer ' + (typeof window !== 'undefined' ? localStorage.getItem('adminToken') || '' : '') },
      }).then(r => r.ok ? r.json() : null).catch(() => null);
      setStatus(s);

      const link = await fetch('/api/v1/trading/latest-sign').then(r => r.json()).catch(() => null);
      if (link?.url && link.url !== lastSignUrl.current) {
        lastSignUrl.current = link.url;
        setSignLink(link);
        notify('New sign request', link.label || 'Tap to open in Xaman');
        if (link.expires) setExpirySec(Math.max(0, Math.floor((new Date(link.expires).getTime() - Date.now()) / 1000)));
      } else if (link?.url) setSignLink(link);

      const pos = await fetch('/api/v1/trading/positions').then(r => r.json()).catch(() => []);
      setPositions(Array.isArray(pos) ? pos : []);

      const txs = await fetch('/api/v1/trading/transactions').then(r => r.json()).catch(() => []);
      setRecentTx(Array.isArray(txs) ? txs : []);

      const reasons = await fetch('/api/v1/trading/scan-reasons').then(r => r.json()).catch(() => []);
      setScanReasons(Array.isArray(reasons) ? reasons : []);
    };
    load();
    const id = setInterval(load, 8000);
    const tick = setInterval(() => setExpirySec(s => s != null && s > 0 ? s - 1 : s), 1000);
    return () => { clearInterval(id); clearInterval(tick); };
  }, [notifEnabled]);

  const postControl = async (action: string, value: any, extra?: Record<string, any>) => {
    const res = await fetch('/api/v1/trading/prepare', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'authorization': 'Bearer ' + (typeof window !== 'undefined' ? localStorage.getItem('adminToken') || '' : '') },
      body: JSON.stringify({ action, value, ...extra }),
    });
    const ok = res.ok;
    const label = `${new Date().toLocaleTimeString()} ${action}${ok ? ' sent' : ' failed'}`;
    setLastAction(label);
    setEvents(e => [label, ...e].slice(0, 15));
  };

  const toggleLock = (which: 'goal' | 'risk' | 'sweep' | 'floor') => {
    if (which === 'goal') {
      const next = !goalLocked;
      setGoalLocked(next);
      saveToServer({ goalLocked: next });
      postControl('lock_goal', { locked: next, goal });
    } else if (which === 'risk') {
      const next = !riskLocked;
      setRiskLocked(next);
      saveToServer({ riskLocked: next });
      postControl('lock_risk', { locked: next, riskLevel });
    } else if (which === 'sweep') {
      const next = !sweepLocked;
      setSweepLocked(next);
      saveToServer({ sweepLocked: next, sweepPct });
      postControl('lock_sweep', { locked: next, sweepPct });
    } else {
      const next = !floorLocked;
      setFloorLocked(next);
      saveToServer({ floorLocked: next, floorXrp });
      postControl('lock_floor', { locked: next, floorXrp });
    }
  };

  const copyWallet = () => {
    navigator.clipboard.writeText(WALLET);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  };

  const rawPnl = status?.netPnl ?? 0.02;
  const feeEstimate = status?.totalFees ?? 0.0416;
  const pnl = status?.netPnlAfterFees ?? (rawPnl - feeEstimate);
  const progress = Math.min(100, Math.max(0, (pnl / goal) * 100));
  const pausedByRisk = pnl < -dailyLossLimit;

  const allTokens = [
    { token: 'XRP', amount: status?.balance?.toFixed?.(2) ?? '—', valueXrp: status?.spendable != null ? `spendable ${Number(status.spendable).toFixed(2)}` : '', pnl: '' },
    ...positions.map(p => ({ token: p.token, amount: p.amount, valueXrp: p.valueXrp ? `${p.valueXrp} XRP` : '', pnl: p.pnl ?? '' })),
  ];
  const totalValue = (Number(status?.balance) || 0) + positions.reduce((s, p) => s + (Number(p.valueXrp) || 0), 0);

  const btn = "rounded-full px-4 py-2.5 text-sm font-medium bg-gradient-to-r from-cyan-500 to-teal-400 text-white shadow-md hover:opacity-90 disabled:opacity-50";
  const btnSecondary = "rounded-full px-4 py-2.5 text-sm font-medium bg-gradient-to-r from-teal-700 to-cyan-800 text-white shadow-md hover:opacity-90";

  const Section = ({ id, title, children }: { id: keyof typeof open; title: string; children: React.ReactNode }) => (
    <div className="bg-black/30 backdrop-blur rounded-2xl mb-3 border border-cyan-900/40">
      <button onClick={() => setOpen(o => ({ ...o, [id]: !o[id] }))} className="w-full text-left px-4 py-3 text-sm font-medium text-cyan-300 flex justify-between">
        {title} <span className="text-cyan-600">{open[id] ? '−' : '+'}</span>
      </button>
      {open[id] && <div className="px-4 pb-4 pt-1">{children}</div>}
    </div>
  );

  const visibleScans = showAllScans ? scanReasons : scanReasons.slice(0, 4);

  return (
    <div className="rounded-3xl p-5 mb-8 bg-gradient-to-b from-cyan-950 via-teal-950 to-slate-950 border border-cyan-800/30 shadow-xl">
      <div className="flex items-center justify-between mb-3">
        <h2 className="text-2xl font-semibold text-white">XRP Trading Desk</h2>
        <button onClick={enableNotifs} className="text-xs text-cyan-300 underline">
          {notifEnabled ? 'Notifications on' : 'Enable notifications'}
        </button>
      </div>
      <p className="text-cyan-200/70 text-sm mb-4">Monitor positions, risk, and sign trades.</p>

      <div className="flex items-center gap-2 mb-4 text-sm">
        <span className="text-cyan-300/70">Trading wallet</span>
        <code className="text-cyan-200 text-xs">{showWallet ? WALLET : WALLET.slice(0, 8) + '…' + WALLET.slice(-6)}</code>
        <button onClick={() => setShowWallet(!showWallet)} className="text-xs text-cyan-400">{showWallet ? 'Hide' : 'Reveal'}</button>
        <button onClick={copyWallet} className="text-xs text-cyan-400">{copied ? 'Copied' : 'Copy'}</button>
      </div>

      <Section id="controls" title="Controls">
        <div className="space-y-4">
          <div>
            <div className="text-xs text-cyan-200/70 mb-1">
              Goal +{goal} XRP / 30d · P&L {pnl.toFixed(2)} after fees ({progress.toFixed(0)}%)
              {pausedByRisk && <span className="ml-2 text-red-400">Paused by daily loss</span>}
            </div>
            <div className="flex items-center gap-2">
              <input type="range" min={5} max={100} value={goal} disabled={goalLocked}
                onChange={(e) => { const v = Number(e.target.value); setGoal(v); postControl('goal', v); saveToServer({ goalXrp: v }); }}
                className="w-full accent-cyan-400 disabled:opacity-40" />
              <button onClick={() => toggleLock('goal')} className="text-xs text-cyan-300 whitespace-nowrap">{goalLocked ? '🔒 Locked' : '🔓 Lock'}</button>
            </div>
          </div>

          <div>
            <div className="text-xs text-cyan-200/70 mb-1">Risk Level {riskLevel} – {riskLabels[riskLevel]}</div>
            <div className="flex items-center gap-2">
              <input type="range" min={1} max={5} value={riskLevel} disabled={riskLocked}
                onChange={(e) => { const v = Number(e.target.value); setRiskLevel(v); postControl('risk_level', v); saveToServer({ riskLevel: v }); }}
                className="w-full accent-cyan-400 disabled:opacity-40" />
              <button onClick={() => toggleLock('risk')} className="text-xs text-cyan-300 whitespace-nowrap">{riskLocked ? '🔒 Locked' : '🔓 Lock'}</button>
            </div>
          </div>

          <div className="text-xs text-cyan-200/70 space-y-2">
            <div>Sweep {sweepPct}% of excess over {floorXrp} XRP</div>
            <div className="flex items-center gap-2">
              <input type="range" min={0} max={100} value={sweepPct} disabled={sweepLocked} onChange={(e) => { const v = Number(e.target.value); setSweepPct(v); postControl('sweep_pct', v, { sweepPct: v }); saveToServer({ sweepPct: v }); }} className="flex-1 disabled:opacity-40" />
              <span className="w-10">{sweepPct}%</span>
              <button onClick={() => toggleLock('sweep')} className="text-xs text-cyan-300 whitespace-nowrap">{sweepLocked ? '🔒 Locked' : '🔓 Lock'}</button>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-cyan-300/70">Floor</span>
              <input type="number" min={0} value={floorXrp} disabled={floorLocked} onChange={(e) => { const v = Number(e.target.value); setFloorXrp(v); postControl('floor_xrp', v, { floorXrp: v }); saveToServer({ floorXrp: v }); }} className="w-24 bg-black/40 border border-cyan-800 rounded px-2 py-1 disabled:opacity-40" />
              <span>XRP</span>
              <button onClick={() => toggleLock('floor')} className="text-xs text-cyan-300 whitespace-nowrap">{floorLocked ? '🔒 Locked' : '🔓 Lock'}</button>
              <span className="text-cyan-200/50">0% keeps all. 100% sweeps all above the floor.</span>
            </div>
            <div className="flex flex-wrap items-center gap-3">
              <span>Daily loss limit</span>
              <input type="number" value={dailyLossLimit} onChange={(e) => { const v = Number(e.target.value); setDailyLossLimit(v); postControl('daily_loss_limit', v); saveToServer({ dailyLossLimitXrp: v }); }}
                className="w-14 bg-black/40 border border-cyan-800 rounded px-1 py-1 text-white" />
              <span>XRP</span>
              <span className="ml-2">Interval</span>
              <select value={intervalMin} onChange={(e) => { const v = Number(e.target.value); setIntervalMin(v); postControl('interval_min', v); saveToServer({ intervalMin: v }); }}
                className="bg-black/40 border border-cyan-800 rounded px-1 py-1 text-white">
                <option value={15}>15m</option><option value={30}>30m</option><option value={60}>1h</option><option value={240}>4h</option>
              </select>
            </div>
          </div>

          {lastAction && <div className="text-xs text-cyan-300/70">{lastAction}</div>}
          <div className="flex flex-wrap gap-2">
            <button onClick={() => { setMode('auto'); postControl('mode', 'auto'); }} className={mode==='auto'?btn:btnSecondary} disabled={pausedByRisk}>Auto</button>
            <button onClick={() => { setMode('exits'); postControl('mode', 'exits'); }} className={mode==='exits'?btn:btnSecondary}>Exits only</button>
            <button onClick={() => { setMode('paused'); postControl('mode', 'paused'); }} className={mode==='paused'?btn:btnSecondary}>Paused</button>
            <button onClick={() => { setPreparing(true); postControl('prepare', 'buy').finally(()=>setPreparing(false)); }} disabled={preparing || pausedByRisk} className={btn}>Buy</button>
            <button onClick={() => { setPreparing(true); postControl('prepare', 'sell').finally(()=>setPreparing(false)); }} disabled={preparing} className={btn}>Sell</button>
            <button onClick={() => postControl('cleanup_trustlines', true)} className={btnSecondary}>Cleanup trust lines</button>
          </div>

          {signLink?.url && (
            <div className="p-3 bg-black/30 rounded-xl text-xs border border-cyan-800/40">
              <div className="text-cyan-300 mb-1">{signLink.label || 'Sign in Xaman'}</div>
              {expirySec != null && <div className="text-cyan-200/60 mb-1">Expires {Math.floor(expirySec/60)}:{String(expirySec%60).padStart(2,'0')}</div>}
              <a href={signLink.url} target="_blank" rel="noopener" className={btn + ' inline-block'}>Open in Xaman</a>
            </div>
          )}
        </div>
      </Section>

      <Section id="scan" title="Last Scan Reasons">
        <ul className="text-xs text-cyan-100/70 space-y-1">
          {visibleScans.map((r, i) => <li key={i} className={r.passed ? 'text-cyan-300' : ''}>{r.token}: {r.reason}</li>)}
        </ul>
        {scanReasons.length > 4 && (
          <button onClick={() => setShowAllScans(!showAllScans)} className="text-xs text-cyan-400 mt-2">
            {showAllScans ? 'Show less' : `Show ${scanReasons.length - 4} more`}
          </button>
        )}
      </Section>

      <Section id="holdings" title="Wallet Holdings">
        <div className="text-xs text-cyan-200/70 mb-2">Total about {totalValue ? totalValue.toFixed(2) : '—'} XRP · P&L {pnl.toFixed(2)} after fees</div>
        <table className="w-full text-xs text-cyan-100/80">
          <thead><tr className="border-b border-cyan-900"><th className="text-left py-1.5">Token</th><th className="text-left py-1.5">Amount</th><th className="text-left py-1.5">Value</th><th className="text-left py-1.5">P&L</th><th className="text-left py-1.5">Actions</th></tr></thead>
          <tbody>
            {allTokens.map((p) => (
              <tr key={p.token} className="border-b border-cyan-950">
                <td className="py-1.5">{p.token}</td>
                <td className="py-1.5">{p.amount}</td>
                <td className="py-1.5">{p.valueXrp}</td>
                <td className="py-1.5">{p.pnl}</td>
                <td className="py-1.5">
                  {p.token !== 'XRP' && Number(p.amount) > 0 && (
                    <>
                      <button onClick={() => postControl('sell_now', p.token)} className="text-red-400 mr-2">Sell</button>
                      <button onClick={() => postControl('move_stop_be', p.token)} className="text-cyan-400">BE</button>
                    </>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </Section>

      <Section id="tx" title="Recent Transactions">
        <table className="w-full text-xs text-cyan-100/80">
          <thead><tr className="border-b border-cyan-900"><th className="text-left py-1.5">Time</th><th className="text-left py-1.5">Type</th><th className="text-left py-1.5">Status</th></tr></thead>
          <tbody>
            {recentTx.map((tx, i) => (
              <tr key={i} className="border-b border-cyan-950"><td className="py-1.5">{tx.time}</td><td className="py-1.5">{tx.type}</td><td className="py-1.5 text-cyan-300">{tx.status}</td></tr>
            ))}
          </tbody>
        </table>
      </Section>

      <Section id="events" title="Event Log">
        <ul className="text-xs text-cyan-200/50 space-y-0.5 max-h-24 overflow-y-auto">
          {events.map((ev, i) => <li key={i}>{ev}</li>)}
        </ul>
      </Section>
    </div>
  );
}
