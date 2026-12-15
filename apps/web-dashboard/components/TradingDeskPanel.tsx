'use client';

import { useEffect, useState } from 'react';

export function TradingDeskPanel() {
  const [autoTrade, setAutoTrade] = useState(true);
  const [risk, setRisk] = useState<'high' | 'low'>('high');
  const [status, setStatus] = useState<any>(null);
  const [signLink, setSignLink] = useState<{ url: string; label: string } | null>(null);
  const [preparing, setPreparing] = useState(false);

  useEffect(() => {
    const load = async () => {
      const s = await fetch('/api/v1/trading/status', {
        headers: { 'x-admin-key': process.env.NEXT_PUBLIC_ADMIN_API_KEY || '' },
      }).then(r => r.ok ? r.json() : null).catch(() => null);
      setStatus(s);

      const link = await fetch('/api/v1/trading/latest-sign').then(r => r.json()).catch(() => null);
      if (link?.url) setSignLink(link);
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
      // Bot will POST the sign link; poll will pick it up
    } finally {
      setPreparing(false);
    }
  };

  return (
    <div className="card p-6 mb-8">
      <h2 className="font-semibold text-dcp-cyan mb-4">XRP Trading Desk</h2>
      <p className="text-sm text-zinc-400 mb-2">Trading wallet: rNBYkS1ZHSekLLoFHGAvbTtgAaXXi9Fm71</p>
      <p className="text-sm text-zinc-400 mb-4">Goal: 100 XRP</p>

      <div className="flex flex-wrap gap-3 mb-4">
        <button onClick={toggleAuto} className="btn btn-primary">Auto Trade: {autoTrade ? 'ON' : 'OFF'}</button>
        <button onClick={toggleRisk} className="btn btn-secondary">Risk: {risk.toUpperCase()}</button>
        <button onClick={() => prepare('buy')} disabled={preparing} className="btn btn-primary bg-green-600">
          {preparing ? 'Preparing…' : 'Prepare Buy'}
        </button>
        <button onClick={() => prepare('sell')} disabled={preparing} className="btn btn-primary bg-red-600">
          {preparing ? 'Preparing…' : 'Prepare Sell'}
        </button>
      </div>

      {signLink?.url ? (
        <div className="mt-4 p-4 border border-dcp-teal rounded">
          <p className="text-sm font-medium text-dcp-cyan mb-2">{signLink.label || 'Sign in Xaman'}</p>
          <a href={signLink.url} target="_blank" rel="noopener" className="btn btn-primary text-sm">
            Open in Xaman
          </a>
          <p className="text-xs text-zinc-500 mt-2 break-all">{signLink.url}</p>
        </div>
      ) : (
        <p className="text-sm text-zinc-500 mt-4">No active sign request. The bot will post one here when a trade is ready.</p>
      )}

      {status && <pre className="mt-4 text-xs text-zinc-400">{JSON.stringify(status, null, 2)}</pre>}
    </div>
  );
}
