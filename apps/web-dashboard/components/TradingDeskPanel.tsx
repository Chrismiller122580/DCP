'use client';

import { useEffect, useState } from 'react';

export function TradingDeskPanel() {
  const [autoTrade, setAutoTrade] = useState(true);
  const [risk, setRisk] = useState<'high' | 'low'>('high');
  const [status, setStatus] = useState<any>(null);
  const [signLink, setSignLink] = useState<{ url: string; label: string } | null>(null);
  const [preparing, setPreparing] = useState(false);
  const [showData, setShowData] = useState(true);
  const [positions, setPositions] = useState<any[]>([]);
  const [recentTx, setRecentTx] = useState<any[]>([]);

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
    const id = setInterval(load, 10000);
    return () => clearInterval(id);
  }, []);

  const toggleAuto = async () => {
    const next = !autoTrade;
    await fetch('/api/v1/trading/mode', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-admin-key': process.env.NEXT_PUBLIC_ADMIN_API_KEY || '' },
      body: JSON.stringify({ autoTrade: next }),
    });
    setAutoTrade(next);
  };

  const toggleRisk = async () => {
    const next = risk === 'high' ? 'low' : 'high';
    await fetch('/api/v1/trading/risk', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-admin-key': process.env.NEXT_PUBLIC_ADMIN_API_KEY || '' },
      body: JSON.stringify({ risk: next }),
    });
    setRisk(next);
  };

  const prepare = async (side: 'buy' | 'sell') => {
    setPreparing(true);
    try {
      await fetch('/api/v1/trading/prepare', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-admin-key': process.env.NEXT_PUBLIC_ADMIN_API_KEY || '' },
        body: JSON.stringify({ side }),
      });
    } finally {
      setPreparing(false);
    }
  };

  return (
    <div className="card p-6 mb-8">
      <h2 className="font-semibold text-dcp-cyan mb-4">XRP Trading Desk</h2>
      <p className="text-sm text-zinc-400 mb-1">Trading wallet: rNBYkS1ZHSekLLoFHGAvbTtgAaXXi9Fm71</p>
      <p className="text-sm text-zinc-400 mb-4">Goal: 100 XRP</p>

      {/* Controls matching the mobile screenshot */}
      <div className="flex flex-wrap gap-3 mb-4">
        <button onClick={toggleAuto} className="btn btn-primary">Auto Trade: {autoTrade ? 'ON' : 'OFF'}</button>
        <button onClick={toggleRisk} className="btn btn-secondary">Risk: {risk.toUpperCase()}</button>
        <button onClick={() => prepare('buy')} disabled={preparing} className="btn btn-primary bg-green-600">
          {preparing ? 'Preparing…' : 'Prepare Buy'}
        </button>
        <button onClick={() => prepare('sell')} disabled={preparing} className="btn btn-primary bg-red-600">
          {preparing ? 'Preparing…' : 'Prepare Sell'}
        </button>
        <button onClick={() => setShowData(!showData)} className="btn btn-secondary text-sm">
          {showData ? 'Hide Data' : 'Show Data'}
        </button>
      </div>

      {/* Sign request area */}
      {signLink?.url ? (
        <div className="mt-2 mb-6 p-4 border border-dcp-teal rounded">
          <p className="text-sm font-medium text-dcp-cyan mb-2">{signLink.label || 'Sign in Xaman'}</p>
          <a href={signLink.url} target="_blank" rel="noopener" className="btn btn-primary text-sm">Open in Xaman</a>
          <p className="text-xs text-zinc-500 mt-2 break-all">{signLink.url}</p>
        </div>
      ) : (
        <p className="text-sm text-zinc-500 mt-2 mb-6">No active sign request. The bot will post one here when a trade is ready.</p>
      )}

      {showData && (
        <>
          <div className="mb-6">
            <h3 className="text-dcp-cyan font-medium mb-2">Open Positions</h3>
            <table className="w-full text-sm text-zinc-300">
              <thead>
                <tr className="border-b border-zinc-700">
                  <th className="text-left py-1">Token</th>
                  <th className="text-left py-1">Amount</th>
                  <th className="text-left py-1">Issuer</th>
                </tr>
              </thead>
              <tbody>
                {positions.length === 0 ? (
                  <tr><td colSpan={3} className="py-2 text-zinc-500">No open positions</td></tr>
                ) : positions.map((p) => (
                  <tr key={p.token} className="border-b border-zinc-800">
                    <td className="py-1">{p.token}</td>
                    <td className="py-1">{p.amount}</td>
                    <td className="py-1">{p.issuer?.slice(0, 12)}…</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div>
            <h3 className="text-dcp-cyan font-medium mb-2">Recent Transactions</h3>
            <table className="w-full text-sm text-zinc-300">
              <thead>
                <tr className="border-b border-zinc-700">
                  <th className="text-left py-1">Time</th>
                  <th className="text-left py-1">Type</th>
                  <th className="text-left py-1">Hash</th>
                  <th className="text-left py-1">Status</th>
                </tr>
              </thead>
              <tbody>
                {recentTx.length === 0 ? (
                  <tr><td colSpan={4} className="py-2 text-zinc-500">No recent transactions</td></tr>
                ) : recentTx.map((tx, i) => (
                  <tr key={i} className="border-b border-zinc-800">
                    <td className="py-1">{tx.time}</td>
                    <td className="py-1">{tx.type}</td>
                    <td className="py-1">{tx.hash}</td>
                    <td className="py-1 text-green-400">{tx.status}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}

      {status && (
        <details className="mt-4">
          <summary className="text-xs text-zinc-500 cursor-pointer">Status JSON</summary>
          <pre className="mt-2 text-xs text-zinc-400">{JSON.stringify(status, null, 2)}</pre>
        </details>
      )}
    </div>
  );
}
