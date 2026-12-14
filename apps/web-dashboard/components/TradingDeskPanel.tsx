'use client';

import { useEffect, useState } from 'react';

export function TradingDeskPanel() {
  const [autoTrade, setAutoTrade] = useState(true);
  const [risk, setRisk] = useState<'high' | 'low'>('high');
  const [status, setStatus] = useState<any>(null);

  useEffect(() => {
    fetch('/api/v1/trading/status')
      .then(r => r.json())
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
    <div className="p-6 border rounded-lg">
      <h2 className="text-xl font-semibold mb-4">XRP Trading Desk</h2>
      <p>Trading wallet: rNBYkS1ZHSekLLoFHGAvbTtgAaXXi9Fm71</p>
      <p>Admin access: Cortlandblackstone@gmail.com</p>

      <div className="flex gap-3 mt-4">
        <button onClick={toggleAuto} className="px-4 py-2 bg-blue-600 text-white rounded">
          Auto Trade: {autoTrade ? 'ON' : 'OFF'}
        </button>
        <button onClick={toggleRisk} className="px-4 py-2 bg-gray-700 text-white rounded">
          Risk: {risk.toUpperCase()}
        </button>
        <button className="px-4 py-2 bg-green-600 text-white rounded">Buy</button>
        <button className="px-4 py-2 bg-red-600 text-white rounded">Sell</button>
      </div>
    </div>
  );
}
