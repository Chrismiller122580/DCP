'use client';

import { useEffect, useState } from 'react';
import { AppHeader } from '@/components/app-header';

export default function AdminUsersPage() {
  const [users, setUsers] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    fetch('/api/v1/admin/users', {
      headers: { 'authorization': 'Bearer ' + (typeof window !== 'undefined' ? localStorage.getItem('adminToken') || '' : '') },
    })
      .then(r => r.ok ? r.json() : [])
      .then(setUsers)
      .catch(() => setUsers([]))
      .finally(() => setLoading(false));
  }, []);

  return (
    <div className="min-h-screen text-white">
      <AppHeader subtitle="ADMIN PORTAL" active="admin" />
      <div className="max-w-5xl mx-auto px-4 sm:px-6 py-8">
        <h1 className="text-2xl font-semibold mb-6">Users</h1>
        {loading ? (
          <div className="text-cyan-200/50">Loading…</div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[480px] text-sm bg-black/30 border border-cyan-900/40 rounded-2xl">
              <thead>
                <tr className="border-b border-cyan-900 text-cyan-300/70 text-left">
                  <th className="px-3 sm:px-4 py-2">Email</th>
                  <th className="px-3 sm:px-4 py-2">Role</th>
                  <th className="px-3 sm:px-4 py-2">Created</th>
                  <th className="px-3 sm:px-4 py-2">Prefs</th>
                </tr>
              </thead>
              <tbody>
                {users.map((u) => (
                  <tr key={u.id} className="border-b border-cyan-950">
                    <td className="px-3 sm:px-4 py-2 break-all">{u.email}</td>
                    <td className="px-3 sm:px-4 py-2">{u.role}</td>
                    <td className="px-3 sm:px-4 py-2 text-cyan-200/50 whitespace-nowrap">{new Date(u.createdAt).toLocaleDateString()}</td>
                    <td className="px-3 sm:px-4 py-2 text-cyan-200/50">{u.preferences ? 'yes' : '—'}</td>
                  </tr>
                ))}
                {users.length === 0 && (
                  <tr><td colSpan={4} className="px-4 py-6 text-center text-cyan-200/40">No users yet</td></tr>
                )}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
