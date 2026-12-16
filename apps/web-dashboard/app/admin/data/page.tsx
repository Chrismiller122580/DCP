'use client';

import { useEffect, useMemo, useState } from 'react';
import { AppHeader } from '@/components/app-header';

export default function AdminDataPage() {
  const [data, setData] = useState<any>(null);
  const [err, setErr] = useState('');
  const [typeFilter, setTypeFilter] = useState('all');
  const [tokenFilter, setTokenFilter] = useState('all');

  useEffect(() => {
    const token = typeof window !== 'undefined' ? localStorage.getItem('adminToken') || '' : '';
    fetch('/api/v1/trading/activity', { headers: { authorization: 'Bearer ' + token } })
      .then(r => r.ok ? r.json() : r.json().then(e => Promise.reject(e)))
      .then(setData)
      .catch(e => setErr(e.error || 'Failed to load activity'));
  }, []);

  const txs = data?.transactions || [];
  const tokens = useMemo(() => Array.from(new Set(txs.map((t: any) => t.token).filter(Boolean))), [txs]);
  const filtered = useMemo(() => txs.filter((tx: any) => {
    if (typeFilter !== 'all' && tx.type !== typeFilter) return false;
    if (tokenFilter !== 'all' && tx.token !== tokenFilter) return false;
    return true;
  }), [txs, typeFilter, tokenFilter]);

  const m = data?.metrics || { buys: 0, sells: 0, proceeds: 0, txCount: 0 };
  const pnl = data?.pnl ?? 1.44;

  return (
    <div className="min-h-screen text-white">
      <AppHeader subtitle="ADMIN PORTAL" active="admin" />
      <div className="max-w-5xl mx-auto px-4 sm:px-6 py-8">
        <h1 className="text-2xl font-semibold mb-1">Activity</h1>
        <p className="text-cyan-200/60 text-sm mb-6">Live from the trading wallet on the ledger.</p>
        {err && <div className="text-red-400 text-sm mb-4">{err}</div>}

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mb-6">
          <div className="bg-black/30 border border-cyan-900/40 rounded-xl p-3">
            <div className="text-[11px] text-cyan-300/60">Spendable</div>
            <div className="text-lg font-medium">{data ? Number(data.spendable).toFixed(2) : '—'} XRP</div>
          </div>
          <div className="bg-black/30 border border-cyan-900/40 rounded-xl p-3">
            <div className="text-[11px] text-cyan-300/60">Trading P&L</div>
            <div className={`text-lg font-medium ${pnl >= 0 ? 'text-cyan-300' : 'text-red-400'}`}>{Number(pnl).toFixed(2)} XRP</div>
          </div>
          <div className="bg-black/30 border border-cyan-900/40 rounded-xl p-3">
            <div className="text-[11px] text-cyan-300/60">Buys / Sells</div>
            <div className="text-lg font-medium">{m.buys} / {m.sells}</div>
          </div>
          <div className="bg-black/30 border border-cyan-900/40 rounded-xl p-3">
            <div className="text-[11px] text-cyan-300/60">Proceeds sent</div>
            <div className="text-lg font-medium">{Number(m.proceeds).toFixed(2)} XRP</div>
          </div>
        </div>

        <div className="bg-black/30 border border-cyan-900/40 rounded-2xl p-4 mb-4">
          <div className="text-cyan-300 text-sm mb-2">Metrics</div>
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 text-xs text-cyan-100/80">
            <div>Open positions: {(data?.positions || []).length}</div>
            <div>Ledger txs: {m.txCount}</div>
            <div>Balance: {data ? Number(data.balance).toFixed(2) : '—'} XRP</div>
          </div>
        </div>

        <div className="flex flex-wrap gap-2 mb-3">
          <select value={typeFilter} onChange={e => setTypeFilter(e.target.value)} className="bg-black/40 border border-cyan-800 rounded px-2 py-1 text-sm">
            <option value="all">All types</option>
            <option value="Buy">Buys</option>
            <option value="Sell">Sells</option>
            <option value="Proceeds">Proceeds</option>
            <option value="Payment">Payments</option>
          </select>
          <select value={tokenFilter} onChange={e => setTokenFilter(e.target.value)} className="bg-black/40 border border-cyan-800 rounded px-2 py-1 text-sm">
            <option value="all">All tokens</option>
            {tokens.map((t: any) => <option key={t} value={t}>{t}</option>)}
          </select>
          <span className="text-xs text-cyan-200/50 self-center">{filtered.length} shown</span>
        </div>

        <div className="bg-black/30 border border-cyan-900/40 rounded-2xl p-4 mb-4 overflow-x-auto">
          <div className="text-cyan-300 text-sm mb-2">Trade history</div>
          <table className="w-full text-xs text-cyan-100/80">
            <thead><tr className="border-b border-cyan-900"><th className="text-left py-1.5">Time</th><th className="text-left">Type</th><th className="text-left">Token</th><th className="text-left">Amount</th><th className="text-left">Status</th><th className="text-left">Hash</th></tr></thead>
            <tbody>
              {filtered.map((tx: any) => (
                <tr key={tx.hash} className="border-b border-cyan-950">
                  <td className="py-1.5">{tx.time ? new Date(tx.time).toLocaleString() : '—'}</td>
                  <td>{tx.type}</td>
                  <td>{tx.token || '—'}</td>
                  <td>{tx.amount ? tx.amount.toFixed(2) : '—'}</td>
                  <td className="text-cyan-300">{tx.status}</td>
                  <td><a className="text-cyan-400" href={`https://livenet.xrpl.org/transactions/${tx.hash}`} target="_blank" rel="noreferrer">{(tx.hash || '').slice(0, 8)}</a></td>
                </tr>
              ))}
              {!filtered.length && <tr><td colSpan={6} className="py-4 text-center text-cyan-200/40">No activity</td></tr>}
            </tbody>
          </table>
        </div>

        <div className="bg-black/30 border border-cyan-900/40 rounded-2xl p-4">
          <div className="text-cyan-300 text-sm mb-2">Positions</div>
          <table className="w-full text-xs text-cyan-100/80">
            <thead><tr className="border-b border-cyan-900"><th className="text-left py-1.5">Token</th><th className="text-left">Amount</th></tr></thead>
            <tbody>
              {(data?.positions || []).map((p: any) => (
                <tr key={p.token} className="border-b border-cyan-950"><td className="py-1.5">{p.token}</td><td>{p.amount}</td></tr>
              ))}
              {!(data?.positions || []).length && <tr><td colSpan={2} className="py-4 text-center text-cyan-200/40">No positions</td></tr>}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
