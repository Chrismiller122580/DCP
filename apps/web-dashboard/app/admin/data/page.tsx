'use client';

import { useEffect, useState, useMemo } from 'react';
import { AppHeader } from '@/components/app-header';

export default function AdminDataPage() {
  const [status, setStatus] = useState<any>(null);
  const [positions, setPositions] = useState<any[]>([]);
  const [txs, setTxs] = useState<any[]>([]);
  const [typeFilter, setTypeFilter] = useState<'all' | 'buy' | 'sell'>('all');
  const [tokenFilter, setTokenFilter] = useState('all');

  useEffect(() => {
    const token = typeof window !== 'undefined' ? localStorage.getItem('adminToken') || '' : '';
    Promise.all([
      fetch('/api/v1/trading/status', { headers: { authorization: 'Bearer ' + token } }).then(r => r.ok ? r.json() : null),
      fetch('/api/v1/trading/positions').then(r => r.json()).catch(() => []),
      fetch('/api/v1/trading/transactions').then(r => r.json()).catch(() => []),
    ]).then(([s, p, t]) => {
      setStatus(s);
      setPositions(Array.isArray(p) ? p : []);
      setTxs(Array.isArray(t) ? t : []);
    });
  }, []);

  const tokens = useMemo(() => {
    const set = new Set<string>();
    txs.forEach(tx => { if (tx.token) set.add(tx.token); });
    positions.forEach(p => { if (p.token) set.add(p.token); });
    return Array.from(set);
  }, [txs, positions]);

  const filtered = useMemo(() => {
    return txs.filter(tx => {
      const type = (tx.type || '').toLowerCase();
      if (typeFilter !== 'all' && !type.includes(typeFilter)) return false;
      if (tokenFilter !== 'all' && tx.token !== tokenFilter) return false;
      return true;
    });
  }, [txs, typeFilter, tokenFilter]);

  const pnl = status?.netPnlAfterFees ?? status?.netPnl ?? 0;
  const balance = status?.spendable ?? status?.balance ?? 0;
  const openCount = positions.filter(p => p.token !== 'XRP' && Number(p.amount) > 0).length;

  // simple sparkline from recent tx counts by type
  const chartPoints = useMemo(() => {
    const buys = filtered.filter(t => (t.type || '').toLowerCase().includes('buy')).length;
    const sells = filtered.filter(t => (t.type || '').toLowerCase().includes('sell')).length;
    const total = Math.max(1, buys + sells);
    return [
      { label: 'Buys', value: buys, color: '#22d3ee' },
      { label: 'Sells', value: sells, color: '#f87171' },
    ];
  }, [filtered]);

  const maxBar = Math.max(1, ...chartPoints.map(c => c.value));

  return (
    <div className="min-h-screen text-white">
      <AppHeader subtitle="ADMIN PORTAL" active="admin" />
      <div className="max-w-5xl mx-auto px-4 sm:px-6 py-8">
        <h1 className="text-2xl font-semibold mb-6">App Data</h1>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mb-6">
          <div className="bg-black/30 border border-cyan-900/40 rounded-xl p-3">
            <div className="text-[11px] text-cyan-300/60">Spendable</div>
            <div className="text-lg font-medium">{Number(balance).toFixed(2)} XRP</div>
          </div>
          <div className="bg-black/30 border border-cyan-900/40 rounded-xl p-3">
            <div className="text-[11px] text-cyan-300/60">P&L after fees</div>
            <div className={`text-lg font-medium ${pnl >= 0 ? 'text-cyan-300' : 'text-red-400'}`}>{pnl.toFixed(2)} XRP</div>
          </div>
          <div className="bg-black/30 border border-cyan-900/40 rounded-xl p-3">
            <div className="text-[11px] text-cyan-300/60">Open positions</div>
            <div className="text-lg font-medium">{openCount}</div>
          </div>
          <div className="bg-black/30 border border-cyan-900/40 rounded-xl p-3">
            <div className="text-[11px] text-cyan-300/60">Transactions</div>
            <div className="text-lg font-medium">{txs.length}</div>
          </div>
        </div>

        <div className="bg-black/30 border border-cyan-900/40 rounded-2xl p-4 mb-6">
          <div className="text-cyan-300 text-sm mb-3">Activity</div>
          <div className="flex items-end gap-6 h-24">
            {chartPoints.map(c => (
              <div key={c.label} className="flex flex-col items-center gap-1">
                <div className="w-8 rounded-t" style={{ height: `${(c.value / maxBar) * 80}px`, background: c.color }} />
                <div className="text-[11px] text-cyan-200/60">{c.label} {c.value}</div>
              </div>
            ))}
          </div>
        </div>

        <div className="flex flex-wrap gap-2 mb-4 text-xs">
          <select value={typeFilter} onChange={(e) => setTypeFilter(e.target.value as any)}
            className="bg-black/40 border border-cyan-800 rounded px-2 py-1">
            <option value="all">All types</option>
            <option value="buy">Buys</option>
            <option value="sell">Sells</option>
          </select>
          <select value={tokenFilter} onChange={(e) => setTokenFilter(e.target.value)}
            className="bg-black/40 border border-cyan-800 rounded px-2 py-1">
            <option value="all">All tokens</option>
            {tokens.map(t => <option key={t} value={t}>{t}</option>)}
          </select>
          <span className="text-cyan-200/50 self-center">{filtered.length} shown</span>
        </div>

        <div className="bg-black/30 border border-cyan-900/40 rounded-2xl overflow-hidden mb-6">
          <div className="px-4 py-2 text-cyan-300 text-sm border-b border-cyan-900">Trade History</div>
          <div className="overflow-x-auto">
            <table className="w-full text-xs min-w-[480px]">
              <thead>
                <tr className="text-cyan-300/60 text-left border-b border-cyan-950">
                  <th className="px-3 py-2">Time</th>
                  <th className="px-3 py-2">Type</th>
                  <th className="px-3 py-2">Token</th>
                  <th className="px-3 py-2">Status</th>
                  <th className="px-3 py-2">Hash</th>
                </tr>
              </thead>
              <tbody>
                {filtered.map((tx, i) => (
                  <tr key={i} className="border-b border-cyan-950/50">
                    <td className="px-3 py-2 whitespace-nowrap">{tx.time || '—'}</td>
                    <td className={`px-3 py-2 ${(tx.type || '').toLowerCase().includes('sell') ? 'text-red-400' : 'text-cyan-300'}`}>{tx.type || '—'}</td>
                    <td className="px-3 py-2">{tx.token || '—'}</td>
                    <td className="px-3 py-2">{tx.status || '—'}</td>
                    <td className="px-3 py-2 text-cyan-200/40 truncate max-w-[120px]">{tx.hash ? tx.hash.slice(0, 10) + '…' : '—'}</td>
                  </tr>
                ))}
                {filtered.length === 0 && (
                  <tr><td colSpan={5} className="px-3 py-6 text-center text-cyan-200/40">No matching trades</td></tr>
                )}
              </tbody>
            </table>
          </div>
        </div>

        <div className="bg-black/30 border border-cyan-900/40 rounded-2xl overflow-hidden">
          <div className="px-4 py-2 text-cyan-300 text-sm border-b border-cyan-900">Positions</div>
          <table className="w-full text-xs">
            <thead>
              <tr className="text-cyan-300/60 text-left border-b border-cyan-950">
                <th className="px-3 py-2">Token</th>
                <th className="px-3 py-2">Amount</th>
                <th className="px-3 py-2">Value (XRP)</th>
                <th className="px-3 py-2">P&L</th>
              </tr>
            </thead>
            <tbody>
              {positions.map((p, i) => (
                <tr key={i} className="border-b border-cyan-950/50">
                  <td className="px-3 py-2">{p.token}</td>
                  <td className="px-3 py-2">{p.amount ?? '—'}</td>
                  <td className="px-3 py-2">{p.valueXrp ?? '—'}</td>
                  <td className={`px-3 py-2 ${Number(p.pnl) >= 0 ? 'text-cyan-300' : 'text-red-400'}`}>{p.pnl ?? '—'}</td>
                </tr>
              ))}
              {positions.length === 0 && (
                <tr><td colSpan={4} className="px-3 py-6 text-center text-cyan-200/40">No positions</td></tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
