'use client';

import { useEffect, useState } from 'react';
import { AppHeader } from '@/components/app-header';

type Notif = { title: string; body: string; at: string };

export default function NotificationsPage() {
  const [items, setItems] = useState<Notif[]>([]);

  function load() {
    try {
      const raw = localStorage.getItem('dcp-notifs');
      setItems(raw ? JSON.parse(raw) : []);
    } catch { setItems([]); }
  }

  useEffect(() => {
    load();
    window.addEventListener('focus', load);
    window.addEventListener('storage', load);
    return () => {
      window.removeEventListener('focus', load);
      window.removeEventListener('storage', load);
    };
  }, []);

  function clear() {
    localStorage.removeItem('dcp-notifs');
    setItems([]);
  }

  return (
    <div className="min-h-screen text-white">
      <AppHeader subtitle="ADMIN PORTAL" active="admin" />
      <div className="max-w-2xl mx-auto px-4 py-8">
        <div className="flex justify-between items-center mb-6">
          <h1 className="text-2xl font-semibold">Notifications</h1>
          {items.length > 0 && (
            <button onClick={clear} className="text-sm text-cyan-400">Clear</button>
          )}
        </div>
        {items.length === 0 && <div className="text-cyan-200/60">No notifications yet.</div>}
        <div className="space-y-2">
          {items.map((n, i) => (
            <div key={i} className="bg-black/30 border border-cyan-900/40 rounded-xl p-4">
              <div className="text-cyan-100 font-medium">{n.title}</div>
              <div className="text-cyan-200/70 text-sm">{n.body}</div>
              <div className="text-cyan-200/40 text-xs mt-1">{new Date(n.at).toLocaleString()}</div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
