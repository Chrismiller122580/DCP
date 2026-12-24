'use client';

import { useEffect, useState } from 'react';
import { adminSessionToken } from '@/lib/adminSession';

type Point = { t: number; c: number };
const RANGES = ['1h', '6h', '24h'] as const;

function linePath(points: Point[], marks: number[], w: number, h: number) {
  const ys = [...points.map((p) => p.c), ...marks.filter((n) => n > 0)];
  const min = Math.min(...ys);
  const max = Math.max(...ys);
  const span = max - min || max * 0.02 || 1;
  const x = (i: number) => (points.length < 2 ? w / 2 : (i / (points.length - 1)) * w);
  const y = (v: number) => h - ((v - min) / span) * (h - 8) - 4;
  const d = points.map((p, i) => `${i === 0 ? 'M' : 'L'}${x(i).toFixed(1)} ${y(p.c).toFixed(1)}`).join(' ');
  return { d, y };
}

export function CoinChart({
  token,
  issuer,
  pnl,
  entry,
  stop,
  target,
  onClose,
}: {
  token: string;
  issuer?: string;
  pnl: number | null;
  entry: number | null;
  stop: number | null;
  target: number | null;
  onClose: () => void;
}) {
  const [range, setRange] = useState<(typeof RANGES)[number]>('6h');
  const [points, setPoints] = useState<Point[]>([]);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let gone = false;
    setLoading(true);
    setError('');
    const auth = adminSessionToken();
    const q = new URLSearchParams({ symbol: token, range });
    if (issuer) q.set('issuer', issuer);
    fetch('/api/v1/trading/chart?' + q.toString(), { headers: { authorization: 'Bearer ' + auth } })
      .then(async (res) => {
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'The chart did not load.');
        if (!gone) setPoints(Array.isArray(data.points) ? data.points : []);
      })
      .catch((err: unknown) => { if (!gone) setError(err instanceof Error ? err.message : 'The chart did not load.'); })
      .finally(() => { if (!gone) setLoading(false); });
    return () => { gone = true; };
  }, [token, range, issuer]);

  const marks = [entry, stop, target].filter((n): n is number => n != null && n > 0);
  const drawn = points.length ? linePath(points, marks, 320, 150) : null;
  const guides = [
    { label: 'Entry', value: entry, color: '#67e8f9' },
    { label: 'Stop', value: stop, color: '#fca5a5' },
    { label: 'Target', value: target, color: '#6ee7b7' },
  ];

  return (
    <div className="fixed inset-0 z-50 bg-black/70 flex items-end sm:items-center justify-center" onClick={onClose}>
      <div className="w-full sm:max-w-md rounded-t-2xl sm:rounded-2xl bg-slate-950 border border-cyan-900/50 p-4" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-start justify-between gap-3">
          <div>
            <div className="text-xs tracking-widest text-cyan-300">CHART</div>
            <div className="text-xl font-semibold text-white">{token}</div>
          </div>
          <div className="text-right">
            <div className={`text-lg font-semibold ${token === 'XRP' ? 'text-white' : pnl != null && pnl < 0 ? 'text-red-300' : 'text-emerald-400'}`}>
              {token === 'XRP'
                ? (points.length ? `$${points[points.length - 1].c.toFixed(4)}` : '—')
                : pnl == null ? '—' : `${pnl >= 0 ? '+' : ''}${pnl.toFixed(2)} XRP`}
            </div>
            <button type="button" onClick={onClose} className="text-sm text-cyan-200">Close</button>
          </div>
        </div>
        <div className="flex gap-2 mt-3">
          {RANGES.map((item) => (
            <button key={item} type="button" onClick={() => setRange(item)} className={`rounded-lg px-3 py-1 text-sm ${range === item ? 'bg-cyan-500 text-white' : 'bg-black/40 text-cyan-200'}`}>{item}</button>
          ))}
        </div>
        <div className="mt-3 h-40">
          {loading ? <div className="text-sm text-cyan-200/70">Loading the trend…</div> : null}
          {error ? <div className="text-sm text-red-300">{error}</div> : null}
          {drawn ? (
            <svg viewBox="0 0 320 150" className="w-full h-40">
              {guides.map((guide) => guide.value != null && guide.value > 0 ? (
                <line key={guide.label} x1="0" x2="320" y1={drawn.y(guide.value)} y2={drawn.y(guide.value)} stroke={guide.color} strokeDasharray="4 4" strokeWidth="1" />
              ) : null)}
              <path d={drawn.d} fill="none" stroke="#22d3ee" strokeWidth="2" />
            </svg>
          ) : null}
        </div>
        {token === 'XRP' ? (
          <div className="text-xs text-cyan-200/80 mt-1">XRP in dollars</div>
        ) : (
          <div className="flex flex-wrap gap-3 text-xs mt-1">
            {guides.map((guide) => (
              <span key={guide.label} style={{ color: guide.color }}>{guide.label} {guide.value != null && guide.value > 0 ? guide.value.toPrecision(4) : '—'}</span>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
