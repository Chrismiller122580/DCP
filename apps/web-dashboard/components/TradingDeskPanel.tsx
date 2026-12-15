'use client';

import { useEffect, useState } from 'react';

export function TradingDeskPanel() {
  const [autoTrade, setAutoTrade] = useState(true);
  const [risk, setRisk] = useState<'high' | 'low'>('high');
  const [signLink, setSignLink] = useState<{ url: string; label: string } | null>(null);
  const [loading, setLoading] = useState(false);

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
        </div>

        {signLink?.url ? (
          <div className="p-4 border border-dcp-teal/40 rounded-lg bg-black/30">
            <p className="text-sm font-medium text-dcp-cyan mb-3">{signLink.label || 'Sign in Xaman'}</p>
            <a href={signLink.url} target="_blank" rel="noopener noreferrer" className="btn btn-primary inline-block">
              Open in Xaman
            </a>
            <p className="text-xs text-zinc-400 mt-2 break-all">{signLink.url}</p>
          </div>
        ) : (
          <p className="text-sm text-zinc-400">No active sign request. The bot will post one here when a trade is ready.</p>
        )}
      </div>
    </section>
  );
}
