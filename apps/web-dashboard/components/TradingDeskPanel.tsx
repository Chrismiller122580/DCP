'use client';

import { useEffect, useState } from 'react';

export function TradingDeskPanel() {
  const [autoTrade, setAutoTrade] = useState(true);
  const [risk, setRisk] = useState<'high' | 'low'>('high');
  const [signLink, setSignLink] = useState<{ url: string; label: string } | null>(null);
  const [loading, setLoading] = useState(false);
  const [showData, setShowData] = useState(true);

  // Placeholder data — will be replaced by live bot/ledger feed
  const positions = [
    { token: 'XAH', amount: '1,443.03', entry: '56.2 XRP', current: '~50.0 XRP', pnl: '-11%' },
    { token: 'RLUSD', amount: '3.90', entry: '1.3225', current: '~1.33', pnl: '+1%' },
  ];

  const recentTx = [
    { time: '5:14 PM', type: 'Buy', detail: '18.90 RLUSD for 25 XRP', status: 'Filled' },
    { time: '4:39 PM', type: 'Payment', detail: '15 RLUSD out (failed)', status: 'Failed' },
  ];

  useEffect(() => {
    const load = async () => {
      try {
        const link = await fetch('/api/v1/trading/latest-sign').then(r => r.json());
        if (link?.url) setSignLink(link);
      } catch {}
    };
    load();
    const id = setInterval(load, 10000);
    return () => clearInterval(id);
  }, []);

  const toggleAuto = async () => {
    setLoading(true);
    const next = !autoTrade;
    await fetch('/api/v1/trading/mode', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-admin-key': process.env.NEXT_PUBLIC_ADMIN_API_KEY || '' },
      body: JSON.stringify({ autoTrade: next }),
    }).catch(() => {});
    setAutoTrade(next);
    setLoading(false);
  };

  const toggleRisk = async () => {
    setLoading(true);
    const next = risk === 'high' ? 'low' : 'high';
    await fetch('/api/v1/trading/risk', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-admin-key': process.env.NEXT_PUBLIC_ADMIN_API_KEY || '' },
      body: JSON.stringify({ risk: next }),
    }).catch(() => {});
    setRisk(next);
    setLoading(false);
  };

  return (
    <section className="dcp-hero p-6 mb-8 relative">
      <div className="relative z-10">
        <h1 className="text-2xl font-semibold text-white mb-1">XRP Trading Desk</h1>
        <p className="text-dcp-teal/80 text-sm mb-6">Monitor positions, risk, and sign trades.</p>

        <div className="flex flex-wrap items-center justify-between gap-4 mb-6">
          <div>
            <p className="text-sm text-zinc-300">Trading wallet</p>
            <p className="mono text-dcp-cyan text-sm">rNBYkS1ZHSekLLoFHGAvbTtgAaXXi9Fm71</p>
            <p className="text-sm text-zinc-300 mt-1">Goal: 100 XRP</p>
          </div>
          <div className="flex flex-wrap gap-2">
            <button onClick={toggleAuto} disabled={loading} className="btn btn-primary">
              Auto Trade: {autoTrade ? 'ON' : 'OFF'}
            </button>
            <button onClick={toggleRisk} disabled={loading} className="btn btn-secondary">
              Risk: {risk.toUpperCase()}
            </button>
          </div>
        </div>

        <div className="flex flex-wrap gap-3 mb-6">
          <button className="btn btn-primary bg-green-600 px-6">Prepare Buy</button>
          <button className="btn btn-primary bg-red-600 px-6">Prepare Sell</button>
          <button onClick={() => setShowData(!showData)} className="btn btn-secondary">
            {showData ? 'Hide' : 'Show'} Data
          </button>
        </div>

        {signLink?.url ? (
          <div className="p-4 border border-dcp-teal/40 rounded-lg bg-black/30 mb-6">
            <p className="text-sm font-medium text-dcp-cyan mb-3">{signLink.label || 'Sign in Xaman'}</p>
            <a href={signLink.url} target="_blank" rel="noopener noreferrer" className="btn btn-primary inline-block">
              Open in Xaman
            </a>
            <p className="text-xs text-zinc-400 mt-2 break-all">{signLink.url}</p>
          </div>
        ) : (
          <p className="text-sm text-zinc-400 mb-6">No active sign request. The bot will post one here when a trade is ready.</p>
        )}

        {showData && (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 mt-4">
            <div className="bg-black/30 rounded-lg p-4">
              <h3 className="font-semibold text-dcp-cyan mb-3">Open Positions</h3>
              <table className="w-full text-sm">
                <thead>
                  <tr className="text-zinc-400 text-left">
                    <th>Token</th><th>Amount</th><th>Entry</th><th>Current</th><th>P&L</th>
                  </tr>
                </thead>
                <tbody>
                  {positions.map(p => (
                    <tr key={p.token} className="border-t border-zinc-800">
                      <td className="py-2">{p.token}</td>
                      <td>{p.amount}</td>
                      <td>{p.entry}</td>
                      <td>{p.current}</td>
                      <td className={p.pnl.startsWith('+') ? 'text-green-400' : 'text-red-400'}>{p.pnl}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="bg-black/30 rounded-lg p-4">
              <h3 className="font-semibold text-dcp-cyan mb-3">Recent Transactions</h3>
              <table className="w-full text-sm">
                <thead>
                  <tr className="text-zinc-400 text-left">
                    <th>Time</th><th>Type</th><th>Detail</th><th>Status</th>
                  </tr>
                </thead>
                <tbody>
                  {recentTx.map((t, i) => (
                    <tr key={i} className="border-t border-zinc-800">
                      <td className="py-2">{t.time}</td>
                      <td>{t.type}</td>
                      <td className="text-xs">{t.detail}</td>
                      <td className={t.status === 'Filled' ? 'text-green-400' : 'text-red-400'}>{t.status}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </div>
    </section>
  );
}
