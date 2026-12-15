'use client';

import { useEffect, useState, useRef } from 'react';

const WALLET = 'rNBYkS1ZHSekLLoFHGAvbTtgAaXXi9Fm71';

export function TradingDeskPanel() {
  const [goal, setGoal] = useState(20);
  const [riskLevel, setRiskLevel] = useState(3);
  const [intervalMin, setIntervalMin] = useState(30);
  const [mode, setMode] = useState<'auto' | 'exits' | 'paused'>('auto');
  const [dailyLossLimit, setDailyLossLimit] = useState(8);
  const [status, setStatus] = useState<any>(null);
  const [signLink, setSignLink] = useState<any>(null);
  const [preparing, setPreparing] = useState(false);
  const [showWallet, setShowWallet] = useState(false);
  const [copied, setCopied] = useState(false);
  const [positions, setPositions] = useState<any[]>([]);
  const [recentTx, setRecentTx] = useState<any[]>([]);
  const [scanReasons, setScanReasons] = useState<any[]>([]);
  const [pnlHistory] = useState<number[]>([-6.13, -6.1, -6.05, -6.0, 0.04]);
  const [allowList] = useState<string[]>(['RLUSD']);
  const [blockList] = useState<string[]>([]);
  const [events, setEvents] = useState<string[]>(['Panel loaded']);
  const [expirySec, setExpirySec] = useState<number | null>(null);
  const [notifEnabled, setNotifEnabled] = useState(false);
  const lastSignUrl = useRef<string | null>(null);

  const [open, setOpen] = useState({
    controls: true,
    scan: true,
    holdings: true,
    tx: true,
    events: false,
  });

  const riskLabels = ['', 'Preserve', 'Low', 'Balanced', 'High', 'Aggressive'];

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

  const enableNotifs = async () => {
    if ('Notification' in window) {
      const perm = await Notification.requestPermission();
      setNotifEnabled(perm === 'granted');
      if (perm === 'granted') notify('DCP Trading Desk', 'Notifications enabled');
    }
  };

  useEffect(() => {
    const load = async () => {
      const s = await fetch('/api/v1/trading/status', {
        headers: { 'x-admin-key': process.env.NEXT_PUBLIC_ADMIN_API_KEY || '' },
      }).then(r => r.ok ? r.json() : null).catch(() => null);
      setStatus(s);

      const link = await fetch('/api/v1/trading/latest-sign').then(r => r.json()).catch(() => null);
      if (link?.url && link.url !== lastSignUrl.current) {
        lastSignUrl.current = link.url;
        setSignLink(link);
        notify('New sign request', link.label || 'Tap to open in Xaman');
        if (link.expires) setExpirySec(Math.max(0, Math.floor((new Date(link.expires).getTime() - Date.now()) / 1000)));
      } else if (link?.url) {
        setSignLink(link);
      }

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

  const postControl = async (action: string, value: any) => {
    await fetch('/api/v1/trading/prepare', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-admin-key': process.env.NEXT_PUBLIC_ADMIN_API_KEY || '' },
      body: JSON.stringify({ action, value }),
    });
    setEvents(e => [`${new Date().toLocaleTimeString()} ${action}`, ...e].slice(0, 15));
  };

  const copyWallet = () => {
    navigator.clipboard.writeText(WALLET);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  };

  const pnl = status?.netPnl ?? 0.04;
  const progress = Math.min(100, Math.max(0, (pnl / goal) * 100));
  const pausedByRisk = pnl < -dailyLossLimit;

  const allTokens = [
    { token: 'XRP', amount: status?.balance?.toFixed?.(2) ?? '—' },
    ...positions.map(p => ({ token: p.token, amount: p.amount })),
    ...(positions.find(p => p.token === 'XAH') ? [] : [{ token: 'XAH', amount: '0' }]),
  ];

  const Section = ({ id, title, children }: { id: keyof typeof open; title: string; children: React.ReactNode }) => (
    <div className="border border-zinc-800 rounded-lg mb-3">
      <button onClick={() => setOpen(o => ({ ...o, [id]: !o[id] }))} className="w-full text-left px-4 py-2 text-sm font-medium text-dcp-cyan flex justify-between">
        {title} <span className="text-zinc-500">{open[id] ? '−' : '+'}</span>
      </button>
      {open[id] && <div className="px-4 pb-3">{children}</div>}
    </div>
  );

  return (
    <div className="card p-5 mb-8">
      <div className="flex items-center justify-between mb-3">
        <h2 className="font-semibold text-dcp-cyan">XRP Trading Desk</h2>
        <button onClick={enableNotifs} className="text-xs text-dcp-cyan underline">
          {notifEnabled ? 'Notifications on' : 'Enable notifications'}
        </button>
      </div>

      <div className="flex items-center gap-2 mb-4 text-sm">
        <span className="text-zinc-400">Wallet:</span>
        <code className="text-zinc-200 text-xs">{showWallet ? WALLET : WALLET.slice(0, 6) + '…' + WALLET.slice(-4)}</code>
        <button onClick={() => setShowWallet(!showWallet)} className="text-xs text-dcp-cyan">{showWallet ? 'Hide' : 'Reveal'}</button>
        <button onClick={copyWallet} className="text-xs text-dcp-cyan">{copied ? 'Copied' : 'Copy'}</button>
      </div>

      <Section id="controls" title="Controls">
        <div className="space-y-3">
          <div>
            <div className="text-xs text-zinc-400 mb-1">Goal +{goal} XRP / 30d · P&L {pnl.toFixed(2)} ({progress.toFixed(0)}%)</div>
            <input type="range" min={5} max={100} value={goal}
              onChange={(e) => { const v = Number(e.target.value); setGoal(v); postControl('goal', v); }}
              className="w-full" />
            <div className="mt-1 flex items-end h-6 gap-px">
              {pnlHistory.map((v, i) => <div key={i} className="bg-dcp-cyan/60 flex-1" style={{ height: `${Math.max(2, Math.abs(v)*3)}px` }} />)}
            </div>
          </div>

          <div>
            <div className="text-xs text-zinc-400 mb-1">Risk Level {riskLevel} – {riskLabels[riskLevel]}</div>
            <input type="range" min={1} max={5} value={riskLevel}
              onChange={(e) => { const v = Number(e.target.value); setRiskLevel(v); postControl('risk_level', v); }}
              className="w-full" />
          </div>

          <div className="flex flex-wrap items-center gap-3 text-xs">
            <span className="text-zinc-400">Daily loss limit</span>
            <input type="number" value={dailyLossLimit} onChange={(e) => setDailyLossLimit(Number(e.target.value))}
              className="w-14 bg-zinc-800 rounded px-1 py-0.5" /> XRP
            {pausedByRisk && <span className="text-red-400">Paused by risk</span>}
            <span className="text-zinc-400 ml-2">Interval</span>
            <select value={intervalMin} onChange={(e) => { const v = Number(e.target.value); setIntervalMin(v); postControl('interval_min', v); }}
              className="bg-zinc-800 rounded px-1 py-0.5">
              <option value={15}>15m</option><option value={30}>30m</option><option value={60}>1h</option><option value={240}>4h</option>
            </select>
          </div>

          <div className="text-xs text-zinc-500">Allow: {allowList.join(', ') || 'none'} · Block: {blockList.join(', ') || 'none'}
            <button onClick={() => postControl('cleanup_trustlines', true)} className="ml-2 text-dcp-cyan">Cleanup trust lines</button>
          </div>

          <div className="flex flex-wrap gap-2">
            <button onClick={() => { setMode('auto'); postControl('mode', 'auto'); }} className={`btn text-xs ${mode==='auto'?'btn-primary':'btn-secondary'}`}>Auto</button>
            <button onClick={() => { setMode('exits'); postControl('mode', 'exits'); }} className={`btn text-xs ${mode==='exits'?'btn-primary':'btn-secondary'}`}>Exits only</button>
            <button onClick={() => { setMode('paused'); postControl('mode', 'paused'); }} className={`btn text-xs ${mode==='paused'?'btn-primary':'btn-secondary'}`}>Paused</button>
            <button onClick={() => { setPreparing(true); postControl('prepare', 'buy').finally(()=>setPreparing(false)); }} disabled={preparing || pausedByRisk} className="btn text-xs btn-primary bg-green-600">Buy</button>
            <button onClick={() => { setPreparing(true); postControl('prepare', 'sell').finally(()=>setPreparing(false)); }} disabled={preparing} className="btn text-xs btn-primary bg-red-600">Sell</button>
          </div>

          {signLink?.url && (
            <div className="p-3 border border-dcp-teal/50 rounded text-xs">
              <div className="text-dcp-cyan mb-1">{signLink.label || 'Sign in Xaman'}</div>
              {expirySec != null && <div className="text-zinc-400 mb-1">Expires {Math.floor(expirySec/60)}:{String(expirySec%60).padStart(2,'0')}</div>}
              <a href={signLink.url} target="_blank" rel="noopener" className="btn btn-primary text-xs">Open in Xaman</a>
            </div>
          )}
        </div>
      </Section>

      <Section id="scan" title="Last Scan Reasons">
        <ul className="text-xs text-zinc-400 space-y-0.5">
          {scanReasons.map((r, i) => <li key={i} className={r.passed ? 'text-green-400' : ''}>{r.token}: {r.reason}</li>)}
        </ul>
      </Section>

      <Section id="holdings" title="Wallet Holdings">
        <table className="w-full text-xs text-zinc-300">
          <thead><tr className="border-b border-zinc-700"><th className="text-left py-1">Token</th><th className="text-left py-1">Amount</th><th className="text-left py-1">Actions</th></tr></thead>
          <tbody>
            {allTokens.map((p) => (
              <tr key={p.token} className="border-b border-zinc-800">
                <td className="py-1">{p.token}</td>
                <td className="py-1">{p.amount}</td>
                <td className="py-1">
                  {p.token !== 'XRP' && Number(p.amount) > 0 && (
                    <>
                      <button onClick={() => postControl('sell_now', p.token)} className="text-red-400 mr-2">Sell</button>
                      <button onClick={() => postControl('move_stop_be', p.token)} className="text-dcp-cyan">BE</button>
                    </>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </Section>

      <Section id="tx" title="Recent Transactions">
        <table className="w-full text-xs text-zinc-300">
          <thead><tr className="border-b border-zinc-700"><th className="text-left py-1">Time</th><th className="text-left py-1">Type</th><th className="text-left py-1">Status</th></tr></thead>
          <tbody>
            {recentTx.map((tx, i) => (
              <tr key={i} className="border-b border-zinc-800"><td className="py-1">{tx.time}</td><td className="py-1">{tx.type}</td><td className="py-1 text-green-400">{tx.status}</td></tr>
            ))}
          </tbody>
        </table>
      </Section>

      <Section id="events" title="Event Log">
        <ul className="text-xs text-zinc-500 space-y-0.5 max-h-24 overflow-y-auto">
          {events.map((ev, i) => <li key={i}>{ev}</li>)}
        </ul>
      </Section>
    </div>
  );
}
