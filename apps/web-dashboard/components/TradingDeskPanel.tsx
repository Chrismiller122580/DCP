'use client';

import { useEffect, useState } from 'react';

export function TradingDeskPanel() {
  const [autoTrade, setAutoTrade] = useState(true);
  const [risk, setRisk] = useState<'high' | 'low'>('high');
  const [status, setStatus] = useState<any>(null);

  useEffect(() => {
    fetch('/api/v1/trading/status')
      .then(r => r.ok ? r.json() : null)
      .then(setStatus)
      .catch(() => {});
  }, []);

  const toggleAuto = async () => {
    const next = !autoTrade;
    await fetch('/api/v1/trading/mode', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ autoTrade: next }),
    });
    setAutoTrade(next);
  };

  const toggleRisk = async () => {
    const next = risk === 'high' ? 'low' : 'high';
    await fetch('/api/v1/trading/risk', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ risk: next }),
    });
    setRisk(next);
  };

  return (
    <div className="card p-6 mb-8">
      <h2 className="font-semibold text-dcp-cyan mb-4">XRP Trading Desk</h2>
      <p className="text-sm text-zinc-400 mb-2">Trading wallet: rNBYkS1ZHSekLLoFHGAvbTtgAaXXi9Fm71</p>
      <p className="text-sm text-zinc-400 mb-4">Goal: 100 XRP</p>

      <div className="flex flex-wrap gap-3">
        <button onClick={toggleAuto} className="btn btn-primary">
          Auto Trade: {autoTrade ? 'ON' : 'OFF'}
        </button>
        <button onClick={toggleRisk} className="btn btn-secondary">
          Risk: {risk.toUpperCase()}
        </button>
        <button className="btn btn-primary bg-green-600">Buy</button>
        <button className="btn btn-primary bg-red-600">Sell</button>
      </div>

      {status && (
        <pre className="mt-4 text-xs text-zinc-400">{JSON.stringify(status, null, 2)}</pre>
      )}
    </div>
  );
}
