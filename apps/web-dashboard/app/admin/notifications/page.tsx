'use client';

import { useEffect, useState } from 'react';
import { AppHeader } from '@/components/app-header';
import { subscribePhone } from '@/lib/phonePush';
import { adminSessionToken } from '@/lib/adminSession';

type Notif = { title: string; body: string; at: string };

export default function NotificationsPage() {
  const [items, setItems] = useState<Notif[]>([]);
  const [note, setNote] = useState('');

  function token() {
    return adminSessionToken();
  }

  function load() {
    const headers = { authorization: 'Bearer ' + token() };
    fetch('/api/v1/notifications', { headers })
      .then((r) => r.ok ? r.json() : [])
      .then((rows) => setItems(Array.isArray(rows) ? rows : []))
      .catch(() => setItems([]));
  }

  useEffect(() => {
    load();
    const id = setInterval(load, 15000);
    return () => clearInterval(id);
  }, []);

  async function clear() {
    await fetch('/api/v1/notifications', { method: 'DELETE', headers: { authorization: 'Bearer ' + token() } });
    setItems([]);
  }

  async function enable() {
    const result = await subscribePhone();
    setNote(result.ok ? 'This phone is registered. Alerts will show here and on the lock screen.' : (result.reason || 'Could not register this phone.'));
  }

  return (
    <div className="min-h-screen text-white">
      <AppHeader subtitle="ADMIN PORTAL" active="admin" />
      <div className="max-w-2xl mx-auto px-4 py-8">
        <div className="flex justify-between items-center mb-6 gap-3">
          <h1 className="text-2xl font-semibold">Notifications</h1>
          <div className="flex gap-4">
            <button onClick={enable} className="text-sm text-cyan-300">Enable on this phone</button>
            {items.length > 0 && <button onClick={clear} className="text-sm text-cyan-400">Clear</button>}
          </div>
        </div>
        {note && <div className="text-sm text-cyan-200 mb-4">{note}</div>}
        {items.length === 0 && <div className="text-cyan-200/60">No notifications yet.</div>}
        <div className="space-y-2">
          {items.map((n, i) => (
            <div key={n.at + i} className="bg-black/30 border border-cyan-900/40 rounded-xl p-4">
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
