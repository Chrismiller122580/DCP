'use client';

import { useEffect, useMemo, useState } from 'react';
import { AppHeader } from '@/components/app-header';

function fmt(n: number | null | undefined) {
  if (n == null || Number.isNaN(n)) return '—';
  return Number(n).toLocaleString(undefined, { maximumFractionDigits: 4 });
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

export default function DataPage() {
  const [data, setData] = useState<any>(null);
  const [typeFilter, setTypeFilter] = useState('all');
  const [tokenFilter, setTokenFilter] = useState('all');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [sweep, setSweep] = useState<any>(null);
  const [tokens, setTokens] = useState<string[]>([]);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    fetch('/api/v1/trading/scan-reasons')
      .then(r => r.ok ? r.json() : [])
      .then(rows => {
        const list = Array.isArray(rows) ? Array.from(new Set(rows.map((r: any) => r.token).filter(Boolean))).sort() : [];
        setTokens(list);
      })
      .catch(() => {});

    const token = typeof window !== 'undefined' ? localStorage.getItem('adminToken') || 'temp-admin-token' : 'temp-admin-token';
    setLoading(true);
    setError(null);

    Promise.all([
      fetch('/api/v1/trading/activity', { headers: { authorization: 'Bearer ' + token } })
        .then(async r => {
          if (!r.ok) throw new Error('activity ' + r.status);
          return r.json();
        }),
      fetch('/api/v1/trading/sweep', { headers: { authorization: 'Bearer ' + token } })
        .then(async r => {
          if (!r.ok) throw new Error('sweep ' + r.status);
          return r.json();
        }),
    ])
      .then(([d, s]) => {
        setData(d);
        setSweep(s);
      })
      .catch(e => setError(e.message || 'Failed to load'))
      .finally(() => setLoading(false));
  }, []);

  const txs = data?.transactions || [];
  const tokens = useMemo(() => Array.from(new Set(txs.map((t: any) => t.token).filter(Boolean))), [txs]);

  const filtered = useMemo(() => txs.filter((tx: any) => {
    if (typeFilter !== 'all' && tx.type !== typeFilter) return false;
    if (tokenFilter !== 'all' && tx.token !== tokenFilter) return false;
    if (fromDate || toDate) {
      const t = tx.time ? new Date(tx.time).getTime() : 0;
      if (fromDate && t < new Date(fromDate).getTime()) return false;
      if (toDate && t > new Date(toDate + 'T23:59:59').getTime()) return false;
    }
    return true;
  }), [txs, typeFilter, tokenFilter, fromDate, toDate]);

  const m = data?.metrics || {};

  function exportCSV() {
    const csv = toCSV(filtered);
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `dcp-trades-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  return (
    <div className="min-h-screen text-white">
      <AppHeader subtitle="ADMIN PORTAL" active="admin" />
      <div className="max-w-3xl mx-auto px-3 sm:px-4 py-4 sm:py-6">
        <h1 className="text-2xl font-semibold mb-4">Data</h1>

        {loading && <div className="text-cyan-300 text-sm mb-4">Loading…</div>}
        {error && <div className="text-red-400 text-sm mb-4">Error: {error}</div>}

        <div className="grid grid-cols-2 gap-2 sm:gap-3 mb-3 sm:mb-4">
          <div className="bg-black/30 border border-cyan-900/40 rounded-2xl p-3 sm:p-4">
            <div className="text-xs text-cyan-300/70">Balance</div>
            <div className="text-xl">{fmt(data?.balance)} XRP</div>
          </div>
          <div className="bg-black/30 border border-cyan-900/40 rounded-2xl p-3 sm:p-4">
            <div className="text-xs text-cyan-300/70">Spendable</div>
            <div className="text-xl">{fmt(data?.spendable)} XRP</div>
          </div>
          <div className="bg-black/30 border border-cyan-900/40 rounded-2xl p-3 sm:p-4">
            <div className="text-xs text-cyan-300/70">Open positions</div>
            <div className="text-xl">{(data?.positions || []).length}</div>
          </div>
          <div className="bg-black/30 border border-cyan-900/40 rounded-2xl p-3 sm:p-4">
            <div className="text-xs text-cyan-300/70">Ledger txs</div>
            <div className="text-xl">{m.txCount || 0}</div>
          </div>
        </div>

        <div className="bg-black/30 border border-cyan-900/40 rounded-2xl p-3 sm:p-4 mb-4">
          <div className="text-cyan-300 text-sm mb-2">Proceeds Fund</div>
          <div className="grid grid-cols-2 gap-3 text-xs">
            <div>
              <div className="text-cyan-200/60">Current balance</div>
              <div className="text-lg text-cyan-100">{sweep?.proceedsBalance != null ? Number(sweep.proceedsBalance).toFixed(2) + ' XRP' : '—'}</div>
            </div>
            <div>
              <div className="text-cyan-200/60">Wallet</div>
              <div className="text-cyan-200 break-all">{sweep?.proceeds || '—'}</div>
            </div>
            <div>
              <div className="text-cyan-200/60">Last sweep</div>
              <div>{sweep?.lastAmount != null ? sweep.lastAmount + ' XRP on ' + (sweep.lastDay || '—') : 'None yet'}</div>
            </div>
            <div>
              <div className="text-cyan-200/60">Sweep settings</div>
              <div>{sweep?.pct ?? '—'}% over {sweep?.floor ?? '—'} XRP @ {sweep?.time || '14:00'} ET</div>
            </div>
          </div>
          {sweep?.lastHash && (
            <a href={'https://livenet.xrpl.org/transactions/' + sweep.lastHash} target="_blank" rel="noreferrer" className="text-xs text-cyan-400 underline mt-2 inline-block">
              Last sweep tx
            </a>
          )}
        </div>

        <div className="flex flex-wrap gap-2 mb-3 items-end">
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
          <label className="text-xs text-cyan-200/70 flex flex-col">
            From
            <input type="date" value={fromDate} onChange={e => setFromDate(e.target.value)} className="bg-black/40 border border-cyan-800 rounded px-2 py-1 text-sm" />
          </label>
          <label className="text-xs text-cyan-200/70 flex flex-col">
            To
            <input type="date" value={toDate} onChange={e => setToDate(e.target.value)} className="bg-black/40 border border-cyan-800 rounded px-2 py-1 text-sm" />
          </label>
          <button onClick={exportCSV} disabled={!filtered.length} className="bg-cyan-700 hover:bg-cyan-600 disabled:opacity-40 text-xs px-3 py-1.5 rounded">
            Export CSV
          </button>
          <span className="text-xs text-cyan-200/50 self-center">{filtered.length} shown</span>
        </div>

        <div className="bg-black/30 border border-cyan-900/40 rounded-2xl p-3 sm:p-4 mb-4">
          <div className="bg-black/30 border border-cyan-900/40 rounded-2xl p-3 sm:p-4 mb-4">
            <div className="text-cyan-300 text-sm mb-2">Token universe</div>
            {tokens.length === 0 ? (
              <div className="text-xs text-cyan-200/50">No tokens in the current scan.</div>
            ) : (
              <div className="flex flex-wrap gap-2">
                {tokens.map(t => (
                  <span key={t} className="text-xs px-2 py-1 rounded-full bg-cyan-950 border border-cyan-800 text-cyan-200">{t}</span>
                ))}
              </div>
            )}
          </div>
          <button type="button" onClick={() => setHistoryOpen(o => !o)} className="w-full flex justify-between items-center text-cyan-300 text-sm mb-2">
            <span>Trade history</span>
            <span className="text-xs text-cyan-200/50">{historyOpen ? '−' : '+'}</span>
          </button>
          {historyOpen && <div className="space-y-2">
            {filtered.map((tx: any) => (
              <a key={tx.hash} href={`https://livenet.xrpl.org/transactions/${tx.hash}`} target="_blank" rel="noreferrer"
                className="block border border-cyan-950 rounded-xl p-3 text-xs">
                <div className="flex justify-between gap-2">
                  <span className="text-cyan-200">{tx.time ? new Date(tx.time).toLocaleString() : '—'}</span>
                  <span className="text-cyan-300">{tx.status}</span>
                </div>
                <div className="flex justify-between gap-2 mt-1">
                  <span>{tx.type}{tx.token ? ` · ${tx.token}` : ''}</span>
                  <span>{fmt(tx.amount)}</span>
                </div>
              </a>
            ))}
            {!filtered.length && <div className="py-4 text-center text-cyan-200/40">No activity</div>}
          </div>}
        </div>

        <div className="bg-black/30 border border-cyan-900/40 rounded-2xl p-3 sm:p-4">
          <div className="text-cyan-300 text-sm mb-2">Positions</div>
          {(data?.positions || []).map((p: any) => (
            <div key={p.token} className="flex justify-between text-xs py-1.5 border-b border-cyan-950">
              <span>{p.token}</span><span>{p.amount}</span>
            </div>
          ))}
          {!(data?.positions || []).length && <div className="py-4 text-center text-cyan-200/40 text-xs">No positions</div>}
        </div>
      </div>
    </div>
  );
}
