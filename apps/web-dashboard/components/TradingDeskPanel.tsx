'use client';

import { useEffect, useState } from 'react';

export function TradingDeskPanel() {
  const [autoTrade, setAutoTrade] = useState(true);
  const [risk, setRisk] = useState<'high' | 'low'>('high');
  const [signLink, setSignLink] = useState<{ url: string; label: string } | null>(null);
  const [loading, setLoading] = useState(false);
  const [showData, setShowData] = useState(true);
  const [live, setLive] = useState<any>(null);
  const [goal, setGoal] = useState(100);
  const [goalInput, setGoalInput] = useState('100');
  const [editingGoal, setEditingGoal] = useState(false);

  useEffect(() => {
    const load = async () => {
      try {
        const [linkRes, liveRes, goalRes] = await Promise.all([
          fetch('/api/v1/trading/latest-sign').then(r => r.json()).catch(() => null),
          fetch('/api/v1/trading/live').then(r => r.json()).catch(() => null),
          fetch('/api/v1/trading/goal').then(r => r.json()).catch(() => null),
        ]);
        if (linkRes?.url) setSignLink(linkRes);
        if (liveRes && !liveRes.error) setLive(liveRes);
        if (goalRes?.goal) {
          setGoal(goalRes.goal);
          setGoalInput(String(goalRes.goal));
        }
      } catch {}
    };
    load();
    const id = setInterval(load, 15000);
    return () => clearInterval(id);
  }, []);

  const saveGoal = async () => {
    const next = Number(goalInput);
    if (isNaN(next) || next <= 0) return;
    await fetch('/api/v1/trading/goal', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ goal: next }),
    });
    setGoal(next);
    setEditingGoal(false);
  };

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
            <div className="flex items-center gap-2 mt-1 text-sm text-zinc-300">
              <span>Balance: {live?.xrpBalance ?? '…'} XRP · Goal:</span>
              {editingGoal ? (
                <>
                  <input
                    className="input w-20 text-xs py-1"
                    value={goalInput}
                    onChange={(e) => setGoalInput(e.target.value)}
                    type="number"
                  />
                  <button onClick={saveGoal} className="btn btn-primary text-xs px-2 py-1">Save</button>
                  <button onClick={() => setEditingGoal(false)} className="btn btn-secondary text-xs px-2 py-1">Cancel</button>
                </>
              ) : (
                <>
                  <span>{goal} XRP</span>
                  <button onClick={() => setEditingGoal(true)} className="text-xs text-dcp-cyan hover:underline">edit</button>
                </>
              )}
            </div>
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

        {showData && live && (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 mt-4">
            <div className="bg-black/30 rounded-lg p-4">
              <h3 className="font-semibold text-dcp-cyan mb-3">Open Positions</h3>
              {live.positions?.length ? (
                <table className="w-full text-sm">
                  <thead>
                    <tr className="text-zinc-400 text-left">
                      <th>Token</th><th>Amount</th><th>Issuer</th>
                    </tr>
                  </thead>
                  <tbody>
                    {live.positions.map((p: any, i: number) => (
                      <tr key={i} className="border-t border-zinc-800">
                        <td className="py-2">{p.token}</td>
                        <td>{p.amount}</td>
                        <td className="text-xs mono">{p.issuer.slice(0, 8)}…</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              ) : (
                <p className="text-sm text-zinc-500">No token positions</p>
              )}
            </div>

            <div className="bg-black/30 rounded-lg p-4">
              <h3 className="font-semibold text-dcp-cyan mb-3">Recent Transactions</h3>
              {live.recentTx?.length ? (
                <table className="w-full text-sm">
                  <thead>
                    <tr className="text-zinc-400 text-left">
                      <th>Time</th><th>Type</th><th>Hash</th><th>Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {live.recentTx.map((t: any, i: number) => (
                      <tr key={i} className="border-t border-zinc-800">
                        <td className="py-2 text-xs">{t.time}</td>
                        <td>{t.type}</td>
                        <td className="text-xs mono">{t.hash}</td>
                        <td className={t.status === 'tesSUCCESS' ? 'text-green-400' : 'text-red-400'}>
                          {t.status === 'tesSUCCESS' ? 'Success' : t.status}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              ) : (
                <p className="text-sm text-zinc-500">No recent transactions</p>
              )}
            </div>
          </div>
        )}
      </div>
    </section>
  );
}
