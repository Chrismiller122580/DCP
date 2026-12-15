'use client';

import { useEffect, useState } from 'react';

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
  const [showData, setShowData] = useState(true);
  const [showWallet, setShowWallet] = useState(false);
  const [copied, setCopied] = useState(false);
  const [positions, setPositions] = useState<any[]>([]);
  const [recentTx, setRecentTx] = useState<any[]>([]);
  const [scanReasons, setScanReasons] = useState<any[]>([]);
  const [pnlHistory] = useState<number[]>([-6.13, -6.1, -6.05, -6.0, 0.04]);
  const [allowList, setAllowList] = useState<string[]>(['RLUSD']);
  const [blockList, setBlockList] = useState<string[]>([]);
  const [events, setEvents] = useState<string[]>(['Panel loaded', 'Goal set to +20 XRP']);
  const [expirySec, setExpirySec] = useState<number | null>(null);

  const riskLabels = ['', 'Preserve', 'Low', 'Balanced', 'High', 'Aggressive'];

  useEffect(() => {
    const load = async () => {
      const s = await fetch('/api/v1/trading/status', {
        headers: { 'x-admin-key': process.env.NEXT_PUBLIC_ADMIN_API_KEY || '' },
      }).then(r => r.ok ? r.json() : null).catch(() => null);
      setStatus(s);

      const link = await fetch('/api/v1/trading/latest-sign').then(r => r.json()).catch(() => null);
      if (link?.url) {
        setSignLink(link);
        if (link.expires) {
          const sec = Math.max(0, Math.floor((new Date(link.expires).getTime() - Date.now()) / 1000));
          setExpirySec(sec);
        }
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
  }, []);

  const postControl = async (action: string, value: any) => {
    await fetch('/api/v1/trading/prepare', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-admin-key': process.env.NEXT_PUBLIC_ADMIN_API_KEY || '' },
      body: JSON.stringify({ action, value }),
    });
    setEvents(e => [`${action}: ${JSON.stringify(value)}`, ...e].slice(0, 20));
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
    { token: 'XRP', amount: status?.balance?.toFixed?.(4) ?? '—', issuer: '—' },
    ...positions,
    ...(positions.find(p => p.token === 'XAH') ? [] : [{ token: 'XAH', amount: '0', issuer: 'rswh1fvy…' }]),
  ];

  return (
    <div className="card p-6 mb-8">
      <h2 className="font-semibold text-dcp-cyan mb-4">XRP Trading Desk</h2>

      <div className="flex items-center gap-2 mb-3 text-sm">
        <span className="text-zinc-400">Trading wallet:</span>
        <code className="text-zinc-200">{showWallet ? WALLET : WALLET.slice(0, 6) + '…' + WALLET.slice(-4)}</code>
        <button onClick={() => setShowWallet(!showWallet)} className="text-xs text-dcp-cyan underline">{showWallet ? 'Hide' : 'Reveal'}</button>
        <button onClick={copyWallet} className="text-xs text-dcp-cyan underline">{copied ? 'Copied' : 'Copy'}</button>
      </div>

      {/* Goal + sparkline */}
      <div className="mb-4">
        <label className="text-sm text-zinc-300">Goal: +{goal} XRP net profit / 30 days</label>
        <input type="range" min={5} max={100} value={goal}
          onChange={(e) => { const v = Number(e.target.value); setGoal(v); postControl('goal', v); }}
          className="w-full mt-1" />
        <p className="text-xs text-zinc-500 mt-1">Current net P&L: {pnl.toFixed(2)} XRP · Progress {progress.toFixed(0)}%</p>
        <div className="mt-1 h-2 bg-zinc-800 rounded overflow-hidden">
          <div className="h-full bg-dcp-cyan" style={{ width: `${progress}%` }} />
        </div>
        <div className="mt-2 flex items-end h-8 gap-0.5">
          {pnlHistory.map((v, i) => (
            <div key={i} className="bg-dcp-cyan/70 flex-1" style={{ height: `${Math.max(4, Math.abs(v) * 4)}px` }} />
          ))}
        </div>
      </div>

      {/* Risk + daily loss */}
      <div className="mb-4">
        <label className="text-sm text-zinc-300">Risk: Level {riskLevel} – {riskLabels[riskLevel]}</label>
        <input type="range" min={1} max={5} value={riskLevel}
          onChange={(e) => { const v = Number(e.target.value); setRiskLevel(v); postControl('risk_level', v); }}
          className="w-full mt-1" />
        <div className="mt-2 flex items-center gap-2 text-sm">
          <span className="text-zinc-400">Daily loss limit:</span>
          <input type="number" value={dailyLossLimit} onChange={(e) => setDailyLossLimit(Number(e.target.value))}
            className="w-16 bg-zinc-800 text-zinc-200 rounded px-1 py-0.5 text-sm" />
          <span className="text-zinc-500">XRP</span>
          {pausedByRisk && <span className="text-red-400 text-xs ml-2">Paused by risk rule</span>}
        </div>
      </div>

      {/* Interval */}
      <div className="mb-4 flex items-center gap-3">
        <label className="text-sm text-zinc-300">Scan interval:</label>
        <select value={intervalMin}
          onChange={(e) => { const v = Number(e.target.value); setIntervalMin(v); postControl('interval_min', v); }}
          className="bg-zinc-800 text-zinc-200 rounded px-2 py-1 text-sm">
          <option value={15}>15 min</option>
          <option value={30}>30 min</option>
          <option value={60}>1 hour</option>
          <option value={240}>4 hours</option>
        </select>
      </div>

      {/* Allow / Block list */}
      <div className="mb-4 text-sm">
        <span className="text-zinc-400">Allow list:</span> {allowList.join(', ') || 'none'}
        <span className="text-zinc-400 ml-4">Block list:</span> {blockList.join(', ') || 'none'}
        <button onClick={() => postControl('cleanup_trustlines', true)} className="ml-4 text-xs text-dcp-cyan underline">Remove empty trust lines</button>
      </div>

      <div className="flex flex-wrap gap-3 mb-4">
        <button onClick={() => { setMode('auto'); postControl('mode', 'auto'); }} className={`btn ${mode==='auto'?'btn-primary':'btn-secondary'}`}>Auto</button>
        <button onClick={() => { setMode('exits'); postControl('mode', 'exits'); }} className={`btn ${mode==='exits'?'btn-primary':'btn-secondary'}`}>Exits only</button>
        <button onClick={() => { setMode('paused'); postControl('mode', 'paused'); }} className={`btn ${mode==='paused'?'btn-primary':'btn-secondary'}`}>Paused</button>
        <button onClick={() => { setPreparing(true); postControl('prepare', 'buy').finally(()=>setPreparing(false)); }} disabled={preparing || pausedByRisk} className="btn btn-primary bg-green-600">{preparing ? 'Preparing…' : 'Prepare Buy'}</button>
        <button onClick={() => { setPreparing(true); postControl('prepare', 'sell').finally(()=>setPreparing(false)); }} disabled={preparing} className="btn btn-primary bg-red-600">{preparing ? 'Preparing…' : 'Prepare Sell'}</button>
        <button onClick={() => setShowData(!showData)} className="btn btn-secondary text-sm">{showData ? 'Hide Data' : 'Show Data'}</button>
      </div>

      {/* Sign link + expiry countdown */}
      {signLink?.url ? (
        <div className="mt-2 mb-6 p-4 border border-dcp-teal rounded">
          <p className="text-sm font-medium text-dcp-cyan mb-2">{signLink.label || 'Sign in Xaman'}</p>
          {expirySec != null && <p className="text-xs text-zinc-400 mb-2">Expires in {Math.floor(expirySec/60)}:{String(expirySec%60).padStart(2,'0')}</p>}
          <a href={signLink.url} target="_blank" rel="noopener" className="btn btn-primary text-sm">Open in Xaman</a>
          {signLink.qr && <img src={signLink.qr} alt="QR" className="w-40 h-40 mt-3 border border-zinc-700 rounded" />}
        </div>
      ) : (
        <p className="text-sm text-zinc-500 mt-2 mb-6">No active sign request.</p>
      )}

      {showData && (
        <>
          <div className="mb-6">
            <h3 className="text-dcp-cyan font-medium mb-2">Last Scan Reasons</h3>
            {scanReasons.length === 0 ? <p className="text-sm text-zinc-500">No scan data yet</p> : (
              <ul className="text-sm text-zinc-300 space-y-1">
                {scanReasons.map((r, i) => (
                  <li key={i} className={r.passed ? 'text-green-400' : 'text-zinc-400'}>{r.token}: {r.reason}</li>
                ))}
              </ul>
            )}
          </div>

          <div className="mb-6">
            <h3 className="text-dcp-cyan font-medium mb-2">Wallet Holdings (all tokens)</h3>
            <table className="w-full text-sm text-zinc-300">
              <thead><tr className="border-b border-zinc-700"><th className="text-left py-1">Token</th><th className="text-left py-1">Amount</th><th className="text-left py-1">Actions</th></tr></thead>
              <tbody>
                {allTokens.map((p) => (
                  <tr key={p.token} className="border-b border-zinc-800">
                    <td className="py-1">{p.token}</td>
                    <td className="py-1">{p.amount}</td>
                    <td className="py-1">
                      {p.token !== 'XRP' && Number(p.amount) > 0 && (
                        <>
                          <button onClick={() => postControl('sell_now', p.token)} className="text-xs text-red-400 mr-2">Sell now</button>
                          <button onClick={() => postControl('move_stop_be', p.token)} className="text-xs text-dcp-cyan">BE stop</button>
                        </>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="mb-6">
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

          {/* Event log */}
          <div>
            <h3 className="text-dcp-cyan font-medium mb-2">Event Log</h3>
            <ul className="text-xs text-zinc-400 space-y-0.5 max-h-32 overflow-y-auto">
              {events.map((ev, i) => <li key={i}>{ev}</li>)}
            </ul>
          </div>
        </>
      )}
    </div>
  );
}
