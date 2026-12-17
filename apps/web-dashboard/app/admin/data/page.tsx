'use client';

import { useEffect, useMemo, useState } from 'react';
import { AppHeader } from '@/components/app-header';

const RANGES = [
  { id: '3h', label: '3h', ms: 3 * 60 * 60 * 1000 },
  { id: '6h', label: '6h', ms: 6 * 60 * 60 * 1000 },
  { id: '24h', label: 'Day', ms: 24 * 60 * 60 * 1000 },
  { id: '7d', label: 'Week', ms: 7 * 24 * 60 * 60 * 1000 },
  { id: '30d', label: 'Month', ms: 30 * 24 * 60 * 60 * 1000 },
  { id: 'all', label: 'All', ms: 0 },
];

function fmt(n: number | null | undefined) {
  if (n == null || Number.isNaN(n)) return '—';
  return Number(n).toLocaleString(undefined, { maximumFractionDigits: 2 });
}

function toCSV(rows: any[]) {
  if (!rows.length) return '';
  const headers = ['time', 'type', 'token', 'amount', 'status', 'hash'];
  const lines = [headers.join(',')];
  for (const tx of rows) {
    lines.push([
      tx.time ? new Date(tx.time).toISOString() : '',
      tx.type || '',
      tx.token || '',
      tx.amount ?? '',
      tx.status || '',
      tx.hash || '',
    ].map(v => `"${String(v).replace(/"/g, '""')}"`).join(','));
  }
  return lines.join('\n');
}

function PnlChart({ points }: { points: { t: number; v: number }[] }) {
  if (points.length < 2) {
    return <div className="h-40 flex items-center justify-center text-cyan-200/50 text-sm">Not enough data</div>;
  }
  const w = 320, h = 140, pad = 8;
  const min = Math.min(...points.map(p => p.v));
  const max = Math.max(...points.map(p => p.v));
  const range = max - min || 1;
  const xs = points.map((_, i) => pad + (i / (points.length - 1)) * (w - pad * 2));
  const ys = points.map(p => h - pad - ((p.v - min) / range) * (h - pad * 2));
  const d = xs.map((x, i) => `${i === 0 ? 'M' : 'L'}${x.toFixed(1)},${ys[i].toFixed(1)}`).join(' ');
  const last = points[points.length - 1].v;
  const color = last >= 0 ? '#34d399' : '#f87171';
  return (
    <svg viewBox={`0 0 ${w} ${h}`} className="w-full h-40">
      <path d={d} fill="none" stroke={color} strokeWidth="2" />
      <circle cx={xs[xs.length - 1]} cy={ys[ys.length - 1]} r="3" fill={color} />
    </svg>
  );
}

export default function DataPage() {
  const [data, setData] = useState<any>(null);
  const [status, setStatus] = useState<any>(null);
  const [range, setRange] = useState('24h');
  const [typeFilter, setTypeFilter] = useState('all');
  const [tokenFilter, setTokenFilter] = useState('all');
  const [historyOpen, setHistoryOpen] = useState(true);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const token = typeof window !== 'undefined' ? localStorage.getItem('adminToken') || 'temp-admin-token' : 'temp-admin-token';
    const load = () => {
      Promise.all([
        fetch('/api/v1/trading/activity', { headers: { authorization: 'Bearer ' + token } }).then(r => r.ok ? r.json() : null),
        fetch('/api/v1/trading/status', { headers: { authorization: 'Bearer ' + token } }).then(r => r.ok ? r.json() : null),
      ]).then(([d, s]) => {
        setData(d);
        setStatus(s);
        setLoading(false);
      }).catch(() => setLoading(false));
    };
    load();
    const id = setInterval(load, 15000);
    return () => clearInterval(id);
  }, []);

  const txs = data?.transactions || [];
  const rangeMs = RANGES.find(r => r.id === range)?.ms || 0;
  const cutoff = rangeMs ? Date.now() - rangeMs : 0;

  const ranged = useMemo(() => txs.filter((tx: any) => {
    if (!cutoff) return true;
    const t = tx.time ? new Date(tx.time).getTime() : 0;
    return t >= cutoff;
  }), [txs, cutoff]);

  const filtered = useMemo(() => ranged.filter((tx: any) => {
    if (typeFilter !== 'all' && tx.type !== typeFilter) return false;
    if (tokenFilter !== 'all' && tx.token !== tokenFilter) return false;
    return true;
  }), [ranged, typeFilter, tokenFilter]);

  const trades = useMemo(() => ranged.filter((t: any) => t.type === 'Buy' || t.type === 'Sell'), [ranged]);
  const buys = trades.filter((t: any) => t.type === 'Buy').length;
  const sells = trades.filter((t: any) => t.type === 'Sell').length;
  const volume = trades.reduce((s: number, t: any) => s + (Number(t.amount) || 0), 0);
  const coins = Array.from(new Set(trades.map((t: any) => t.token).filter(Boolean)));
  const txTokens = useMemo(() => Array.from(new Set(txs.map((t: any) => t.token).filter(Boolean))).sort(), [txs]);

  const pnl = status?.netPnl ?? status?.net_trading_pnl_xrp ?? 0;

  // Build a simple cumulative P&L series from trades (placeholder slope if no real P&L per trade)
  const chartPoints = useMemo(() => {
    const sorted = [...trades].sort((a, b) => new Date(a.time).getTime() - new Date(b.time).getTime());
    if (!sorted.length) return [];
    let cum = 0;
    return sorted.map((t: any) => {
      const amt = Number(t.amount) || 0;
      cum += t.type === 'Sell' ? amt * 0.02 : -amt * 0.01; // rough proxy until real P&L per trade exists
      return { t: new Date(t.time).getTime(), v: cum };
    });
  }, [trades]);

  function exportCSV() {
    const csv = toCSV(filtered);
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `dcp-trades-${range}-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  return (
    <div className="min-h-screen text-white">
      <AppHeader subtitle="ADMIN PORTAL" active="admin" />
      <div className="max-w-3xl mx-auto px-3 sm:px-4 py-4 sm:py-6">
        <div className="flex items-center justify-between mb-3">
          <h1 className="text-2xl font-semibold">Data</h1>
          {loading && <span className="text-sm text-cyan-300">Updating…</span>}
        </div>

        <div className="flex gap-2 mb-4 overflow-x-auto">
          {RANGES.map(r => (
            <button key={r.id} onClick={() => setRange(r.id)}
              className={`px-4 py-2 rounded-full text-sm font-medium whitespace-nowrap ${range === r.id ? 'bg-cyan-500 text-white' : 'bg-black/40 text-cyan-200 border border-cyan-800'}`}>
              {r.label}
            </button>
          ))}
        </div>

        <div className="bg-black/30 border border-cyan-900/40 rounded-2xl p-4 mb-4">
          <div className="flex items-center justify-between mb-2">
            <div>
              <div className="text-sm text-cyan-300/80">Net P&L</div>
              <div className={`text-3xl font-semibold ${pnl >= 0 ? 'text-emerald-400' : 'text-red-400'}`}>
                {pnl >= 0 ? '+' : ''}{fmt(pnl)} XRP
              </div>
            </div>
            <div className="text-right text-sm text-cyan-200/70">
              <div>{trades.length} trades</div>
              <div>{buys} buy · {sells} sell</div>
            </div>
          </div>
          <PnlChart points={chartPoints} />
        </div>

        <div className="grid grid-cols-2 gap-2 mb-4">
          <div className="bg-black/30 border border-cyan-900/40 rounded-2xl p-4">
            <div className="text-sm text-cyan-300/80">Volume</div>
            <div className="text-xl font-medium">{fmt(volume)} XRP</div>
          </div>
          <div className="bg-black/30 border border-cyan-900/40 rounded-2xl p-4">
            <div className="text-sm text-cyan-300/80">Coins</div>
            <div className="text-xl font-medium">{coins.length}</div>
            <div className="text-sm text-cyan-200/60 truncate">{coins.join(', ') || '—'}</div>
          </div>
          <div className="bg-black/30 border border-cyan-900/40 rounded-2xl p-4">
            <div className="text-sm text-cyan-300/80">Balance</div>
            <div className="text-xl font-medium">{fmt(data?.balance)} XRP</div>
          </div>
          <div className="bg-black/30 border border-cyan-900/40 rounded-2xl p-4">
            <div className="text-sm text-cyan-300/80">Spendable</div>
            <div className="text-xl font-medium">{fmt(data?.spendable)} XRP</div>
          </div>
        </div>

        <div className="flex flex-wrap gap-2 mb-4 items-center">
          <select value={typeFilter} onChange={e => setTypeFilter(e.target.value)} className="bg-black/40 border border-cyan-800 rounded-lg px-3 py-2 text-sm">
            <option value="all">All types</option>
            <option value="Buy">Buy</option>
            <option value="Sell">Sell</option>
            <option value="Payment">Payment</option>
            <option value="TrustSet">TrustSet</option>
          </select>
          <select value={tokenFilter} onChange={e => setTokenFilter(e.target.value)} className="bg-black/40 border border-cyan-800 rounded-lg px-3 py-2 text-sm">
            <option value="all">All tokens</option>
            {txTokens.map(t => <option key={t} value={t}>{t}</option>)}
          </select>
          <button onClick={exportCSV} disabled={!filtered.length} className="bg-cyan-600 hover:bg-cyan-500 disabled:opacity-40 text-sm px-4 py-2 rounded-lg">
            Export
          </button>
          <span className="text-sm text-cyan-200/60">{filtered.length} shown</span>
        </div>

        <div className="bg-black/30 border border-cyan-900/40 rounded-2xl p-4">
          <button type="button" onClick={() => setHistoryOpen(o => !o)} className="w-full flex justify-between items-center text-cyan-300 text-base mb-2">
            <span>Trade history</span>
            <span className="text-sm text-cyan-200/50">{historyOpen ? '−' : '+'}</span>
          </button>
          {historyOpen && (
            <div className="space-y-2">
              {filtered.map((tx: any) => (
                <a key={tx.hash} href={`https://livenet.xrpl.org/transactions/${tx.hash}`} target="_blank" rel="noreferrer"
                  className="block border border-cyan-950 rounded-xl p-3 text-sm">
                  <div className="flex justify-between gap-2">
                    <span className="text-cyan-200">{tx.time ? new Date(tx.time).toLocaleString() : '—'}</span>
                    <span className={tx.type === 'Buy' ? 'text-emerald-400' : tx.type === 'Sell' ? 'text-red-400' : 'text-cyan-300'}>{tx.type}</span>
                  </div>
                  <div className="flex justify-between gap-2 mt-1">
                    <span>{tx.token || '—'}</span>
                    <span>{fmt(tx.amount)}</span>
                  </div>
                </a>
              ))}
              {!filtered.length && <div className="py-6 text-center text-cyan-200/40">No activity in this range</div>}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
