'use client';

import { useEffect, useState } from 'react';

export function TradingDeskPanel() {
  const [goal, setGoal] = useState(20);
  const [riskLevel, setRiskLevel] = useState(3);
  const [intervalMin, setIntervalMin] = useState(30);
  const [mode, setMode] = useState<'auto' | 'exits' | 'paused'>('auto');
  const [status, setStatus] = useState<any>(null);
  const [signLink, setSignLink] = useState<any>(null);
  const [preparing, setPreparing] = useState(false);
  const [showData, setShowData] = useState(true);
  const [positions, setPositions] = useState<any[]>([]);
  const [recentTx, setRecentTx] = useState<any[]>([]);

  const riskLabels = ['', 'Preserve', 'Low', 'Balanced', 'High', 'Aggressive'];

  useEffect(() => {
    const load = async () => {
      const s = await fetch('/api/v1/trading/status', {
        headers: { 'x-admin-key': process.env.NEXT_PUBLIC_ADMIN_API_KEY || '' },
      }).then(r => r.ok ? r.json() : null).catch(() => null);
      setStatus(s);

      const link = await fetch('/api/v1/trading/latest-sign').then(r => r.json()).catch(() => null);
      if (link?.url) setSignLink(link);

      const pos = await fetch('/api/v1/trading/positions').then(r => r.json()).catch(() => []);
      setPositions(Array.isArray(pos) ? pos : []);

      const txs = await fetch('/api/v1/trading/transactions').then(r => r.json()).catch(() => []);
      setRecentTx(Array.isArray(txs) ? txs : []);
    };
    load();
    const id = setInterval(load, 8000);
    return () => clearInterval(id);
  }, []);

  const postControl = async (action: string, value: any) => {
    await fetch('/api/v1/trading/prepare', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-admin-key': process.env.NEXT_PUBLIC_ADMIN_API_KEY || '' },
      body: JSON.stringify({ action, value }),
    });
  };

  const equity = status?.tradingEquity ?? 30.6;
  const pnl = status?.netPnl ?? -6.08;
  const progress = Math.min(100, Math.max(0, (pnl / goal) * 100));

  return (
    <div className="card p-6 mb-8">
      <h2 className="font-semibold text-dcp-cyan mb-4">XRP Trading Desk</h2>
      <p className="text-sm text-zinc-400 mb-1">Trading wallet: rNBYkS1ZHSekLLoFHGAvbTtgAaXXi9Fm71</p>

      {/* Goal */}
      <div className="mb-4">
        <label className="text-sm text-zinc-300">Goal: +{goal} XRP net profit / 30 days</label>
        <input
          type="range" min={5} max={100} value={goal}
          onChange={(e) => { const v = Number(e.target.value); setGoal(v); postControl('goal', v); }}
          className="w-full mt-1"
        />
        <p className="text-xs text-zinc-500 mt-1">Current net P&L: {pnl.toFixed(2)} XRP · Progress {progress.toFixed(0)}%</p>
        <div className="mt-1 h-2 bg-zinc-800 rounded overflow-hidden">
          <div className="h-full bg-dcp-cyan" style={{ width: `${progress}%` }} />
        </div>
      </div>

      {/* Risk meter */}
      <div className="mb-4">
        <label className="text-sm text-zinc-300">Risk: Level {riskLevel} – {riskLabels[riskLevel]}</label>
        <input
          type="range" min={1} max={5} value={riskLevel}
          onChange={(e) => { const v = Number(e.target.value); setRiskLevel(v); postControl('risk_level', v); }}
          className="w-full mt-1"
        />
      </div>

      {/* Interval */}
      <div className="mb-4">
        <label className="text-sm text-zinc-300">Scan interval: {intervalMin} min</label>
        <select
          value={intervalMin}
          onChange={(e) => { const v = Number(e.target.value); setIntervalMin(v); postControl('interval_min', v); }}
          className="ml-2 bg-zinc-800 text-zinc-200 rounded px-2 py-1 text-sm"
        >
          <option value={15}>15 min</option>
          <option value={30}>30 min</option>
          <option value={60}>1 hour</option>
          <option value={240}>4 hours</option>
        </select>
      </div>

      {/* Mode + actions */}
      <div className="flex flex-wrap gap-3 mb-4">
        <button onClick={() => { setMode('auto'); postControl('mode', 'auto'); }} className={`btn ${mode==='auto'?'btn-primary':'btn-secondary'}`}>Auto</button>
        <button onClick={() => { setMode('exits'); postControl('mode', 'exits'); }} className={`btn ${mode==='exits'?'btn-primary':'btn-secondary'}`}>Exits only</button>
        <button onClick={() => { setMode('paused'); postControl('mode', 'paused'); }} className={`btn ${mode==='paused'?'btn-primary':'btn-secondary'}`}>Paused</button>
        <button onClick={() => { setPreparing(true); postControl('prepare', 'buy').finally(()=>setPreparing(false)); }} disabled={preparing} className="btn btn-primary bg-green-600">
          {preparing ? 'Preparing…' : 'Prepare Buy'}
        </button>
        <button onClick={() => { setPreparing(true); postControl('prepare', 'sell').finally(()=>setPreparing(false)); }} disabled={preparing} className="btn btn-primary bg-red-600">
          {preparing ? 'Preparing…' : 'Prepare Sell'}
        </button>
        <button onClick={() => setShowData(!showData)} className="btn btn-secondary text-sm">{showData ? 'Hide Data' : 'Show Data'}</button>
      </div>

      {/* Sign link */}
      {signLink?.url ? (
        <div className="mt-2 mb-6 p-4 border border-dcp-teal rounded">
          <p className="text-sm font-medium text-dcp-cyan mb-2">{signLink.label || 'Sign in Xaman'}</p>
          {signLink.status && <p className="text-xs text-zinc-400 mb-2">Status: {signLink.status}</p>}
          <a href={signLink.url} target="_blank" rel="noopener" className="btn btn-primary text-sm">Open in Xaman</a>
          {signLink.qr && <img src={signLink.qr} alt="QR" className="w-40 h-40 mt-3 border border-zinc-700 rounded" />}
        </div>
      ) : (
        <p className="text-sm text-zinc-500 mt-2 mb-6">No active sign request.</p>
      )}

      {showData && (
        <>
          <div className="mb-6">
            <h3 className="text-dcp-cyan font-medium mb-2">Wallet Holdings</h3>
            <p className="text-sm text-zinc-400 mb-2">XRP: {status?.balance?.toFixed?.(2) ?? '—'} (spendable {status?.spendable?.toFixed?.(2) ?? '—'})</p>
            <table className="w-full text-sm text-zinc-300">
              <thead><tr className="border-b border-zinc-700"><th className="text-left py-1">Token</th><th className="text-left py-1">Amount</th></tr></thead>
              <tbody>
                {positions.map((p) => (
                  <tr key={p.token} className="border-b border-zinc-800"><td className="py-1">{p.token}</td><td className="py-1">{p.amount}</td></tr>
                ))}
              </tbody>
            </table>
          </div>
          <div>
            <h3 className="text-dcp-cyan font-medium mb-2">Recent Transactions</h3>
            <table className="w-full text-sm text-zinc-300">
              <thead><tr className="border-b border-zinc-700"><th className="text-left py-1">Time</th><th className="text-left py-1">Type</th><th className="text-left py-1">Status</th></tr></thead>
              <tbody>
                {recentTx.map((tx, i) => (
                  <tr key={i} className="border-b border-zinc-800"><td className="py-1">{tx.time}</td><td className="py-1">{tx.type}</td><td className="py-1 text-green-400">{tx.status}</td></tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </div>
  );
}
