'use client';

import { useEffect, useState } from 'react';
import { AppHeader } from '@/components/app-header';

export default function AdminDataPage() {
  const [status, setStatus] = useState<any>(null);
  const [positions, setPositions] = useState<any[]>([]);
  const [txs, setTxs] = useState<any[]>([]);

  useEffect(() => {
    const key = process.env.NEXT_PUBLIC_ADMIN_API_KEY || '';
    Promise.all([
      fetch('/api/v1/trading/status', { headers: { 'x-admin-key': key } }).then(r => r.ok ? r.json() : null),
      fetch('/api/v1/trading/positions').then(r => r.json()).catch(() => []),
      fetch('/api/v1/trading/transactions').then(r => r.json()).catch(() => []),
    ]).then(([s, p, t]) => {
      setStatus(s);
      setPositions(Array.isArray(p) ? p : []);
      setTxs(Array.isArray(t) ? t : []);
    });
  }, []);

  return (
    <div className="min-h-screen text-white">
      <AppHeader subtitle="ADMIN PORTAL" active="admin" />
      <div className="max-w-5xl mx-auto px-6 py-8">
        <h1 className="text-2xl font-semibold mb-6">App Data</h1>
        <div className="grid gap-4 md:grid-cols-2">
          <div className="bg-black/30 border border-cyan-900/40 rounded-2xl p-4">
            <div className="text-cyan-300 mb-2">Trading Status</div>
            <pre className="text-xs text-cyan-100/70 overflow-auto">{JSON.stringify(status, null, 2)}</pre>
          </div>
          <div className="bg-black/30 border border-cyan-900/40 rounded-2xl p-4">
            <div className="text-cyan-300 mb-2">Positions ({positions.length})</div>
            <pre className="text-xs text-cyan-100/70 overflow-auto">{JSON.stringify(positions, null, 2)}</pre>
          </div>
          <div className="bg-black/30 border border-cyan-900/40 rounded-2xl p-4 md:col-span-2">
            <div className="text-cyan-300 mb-2">Recent Transactions ({txs.length})</div>
            <pre className="text-xs text-cyan-100/70 overflow-auto">{JSON.stringify(txs, null, 2)}</pre>
          </div>
        </div>
      </div>
    </div>
  );
}
