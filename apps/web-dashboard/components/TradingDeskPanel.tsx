'use client';

import { useEffect, useState } from 'react';

export function TradingDeskPanel() {
  const [autoTrade, setAutoTrade] = useState(true);
  const [risk, setRisk] = useState<'high' | 'low'>('high');
  const [status, setStatus] = useState<any>(null);
  const [lastTx, setLastTx] = useState<string | null>(null);

  useEffect(() => {
    fetch('/api/v1/trading/status', {
      headers: { 'x-admin-key': process.env.NEXT_PUBLIC_ADMIN_API_KEY || '' },
    })
      .then(r => r.ok ? r.json() : null)
      .then(setStatus)
      .catch(() => {});
  }, []);

  const toggleAuto = async () => {
    const next = !autoTrade;
    await fetch('/api/v1/trading/mode', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-admin-key': process.env.NEXT_PUBLIC_ADMIN_API_KEY || '',
      },
      body: JSON.stringify({ autoTrade: next }),
    });
    setAutoTrade(next);
  };

  const toggleRisk = async () => {
    const next = risk === 'high' ? 'low' : 'high';
    await fetch('/api/v1/trading/risk', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-admin-key': process.env.NEXT_PUBLIC_ADMIN_API_KEY || '',
      },
      body: JSON.stringify({ risk: next }),
    });
    setRisk(next);
  };

  const copyLastTx = () => {
    if (lastTx) navigator.clipboard.writeText(lastTx);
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
        <button className="btn btn-primary bg-green-600" onClick={() => setLastTx('{\"TransactionType\":\"OfferCreate\",...}')}>
          Buy
        </button>
        <button className="btn btn-primary bg-red-600" onClick={() => setLastTx('{\"TransactionType\":\"OfferCreate\",...}')}>
          Sell
        </button>
      </div>

      {lastTx && (
        <div className="mt-4">
          <button onClick={copyLastTx} className="btn btn-secondary text-xs">Copy JSON</button>
          <pre className="mt-2 text-xs text-zinc-400 break-all">{lastTx}</pre>
        </div>
      )}

      {status && (
        <pre className="mt-4 text-xs text-zinc-400">{JSON.stringify(status, null, 2)}</pre>
      )}
    </div>
  );
}
