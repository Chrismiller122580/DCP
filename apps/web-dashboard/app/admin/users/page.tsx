'use client';

import { useEffect, useState } from 'react';
import { AppHeader } from '@/components/app-header';

export default function AdminUsersPage() {
  const [users, setUsers] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const token = typeof window !== 'undefined' ? localStorage.getItem('adminToken') || 'temp-admin-token' : 'temp-admin-token';
    fetch('/api/v1/admin/users', { headers: { authorization: 'Bearer ' + token } })
      .then(async r => {
        if (!r.ok) throw new Error('Failed to load (' + r.status + ')');
        return r.json();
      })
      .then(setUsers)
      .catch(e => setError(e.message || 'Failed'))
      .finally(() => setLoading(false));
  }, []);

  return (
    <div className="min-h-screen text-white">
      <AppHeader subtitle="ADMIN PORTAL" active="admin" />
      <div className="max-w-5xl mx-auto px-4 sm:px-6 py-8">
        <h1 className="text-2xl font-semibold mb-2">Users</h1>
        <p className="text-xs text-cyan-200/50 mb-6">Admin accounts that can access this portal.</p>

        {loading && <div className="text-cyan-300 text-sm">Loading…</div>}
        {error && <div className="text-red-400 text-sm mb-4">{error}</div>}

        {!loading && !error && (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[480px] text-sm bg-black/30 border border-cyan-900/40 rounded-2xl overflow-hidden">
              <thead>
                <tr className="border-b border-cyan-900 text-cyan-300/70 text-left">
                  <th className="px-3 sm:px-4 py-3">Email</th>
                  <th className="px-3 sm:px-4 py-3">Role</th>
                  <th className="px-3 sm:px-4 py-3">Created</th>
                  <th className="px-3 sm:px-4 py-3">Prefs</th>
                </tr>
              </thead>
              <tbody>
                {users.map((u) => (
                  <tr key={u.id} className="border-b border-cyan-950 last:border-0">
                    <td className="px-3 sm:px-4 py-3 break-all">{u.email}</td>
                    <td className="px-3 sm:px-4 py-3 capitalize">{u.role || 'admin'}</td>
                    <td className="px-3 sm:px-4 py-3 text-cyan-200/50 whitespace-nowrap">
                      {u.createdAt ? new Date(u.createdAt).toLocaleDateString() : '—'}
                    </td>
                    <td className="px-3 sm:px-4 py-3 text-cyan-200/50">{u.preferences ? 'yes' : '—'}</td>
                  </tr>
                ))}
                {users.length === 0 && (
                  <tr>
                    <td colSpan={4} className="px-4 py-8 text-center text-cyan-200/40">
                      No users yet. The admin account is created on first login.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
