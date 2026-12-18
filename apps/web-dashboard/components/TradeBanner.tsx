'use client';

import { useEffect, useRef, useState } from 'react';

type Tx = {
  hash?: string;
  type?: string;
  token?: string;
  amount?: string | number;
  status?: string;
  time?: string;
};

function keyOf(tx: Tx, i: number) {
  return tx.hash || `${tx.time || ''}|${tx.type || ''}|${tx.token || ''}|${tx.amount || ''}|${i}`;
}

export function TradeBanner({ txs }: { txs: Tx[] }) {
  const seen = useRef<Set<string> | null>(null);
  const [queue, setQueue] = useState<Tx[]>([]);
  const current = queue[0];

  useEffect(() => {
    const keys = txs.map(keyOf);
    if (seen.current === null) {
      seen.current = new Set(keys);
      return;
    }
    const fresh: Tx[] = [];
    txs.forEach((tx, i) => {
      const key = keyOf(tx, i);
      if (seen.current!.has(key)) return;
      seen.current!.add(key);
      const type = String(tx.type || '');
      if (type !== 'Buy' && type !== 'Sell') return;
      if (tx.status && tx.status !== 'Success') return;
      fresh.push(tx);
    });
    if (fresh.length) setQueue((prev) => [...prev, ...fresh].slice(-6));
  }, [txs]);

  useEffect(() => {
    if (!current) return;
    const id = setTimeout(() => setQueue((prev) => prev.slice(1)), 7000);
    return () => clearTimeout(id);
  }, [current]);

  if (!current) return null;
  const buy = current.type === 'Buy';
  const price = current.amount != null && current.amount !== '' ? `${current.amount} XRP` : '';
  const text = `${buy ? 'Bought' : 'Sold'} ${current.token || ''} ${price}`.replace(/\s+/g, ' ').trim();

  return (
    <div className="overflow-hidden rounded-xl mb-3 border border-cyan-700/40 bg-black/40">
      <div key={keyOf(current, 0)} className="whitespace-nowrap py-2.5 text-base font-semibold" style={{ animation: 'dcp-trade-slide 6.5s linear' }}>
        <span className={buy ? 'text-emerald-400' : 'text-amber-300'}>{text}</span>
      </div>
      <style>{`@keyframes dcp-trade-slide { from { transform: translateX(100%); } to { transform: translateX(-100%); } }`}</style>
    </div>
  );
}
