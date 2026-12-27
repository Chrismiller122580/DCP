'use client';

import Image from 'next/image';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { clearLegacyAdminToken } from '@/lib/adminSession';

export default function AdminLoginPage() {
  const router = useRouter();
  const [email, setEmail] = useState('Cortlandblackstone@gmail.com');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true);
    setError(null);
    try {
      const res = await fetch('/api/admin/auth/login', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, password }),
      });
      if (!res.ok) throw new Error('Invalid credentials');
      const data = await res.json();
      if (!data.success) throw new Error('Login did not return a session');
      clearLegacyAdminToken();
      router.push('/admin');
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Login failed');
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="min-h-screen flex flex-col">
      <div className="flex-1 flex items-center justify-center px-6 py-12">
        <div className="w-full max-w-md">
          <Link href="/" className="flex items-center justify-center gap-3 mb-10 hover:opacity-90 transition-opacity">
            <Image src="/brand/dcp-icon.png" alt="" width={40} height={40} className="rounded-xl" />
            <Image src="/brand/dcp-logo-100.png" alt="Direct Connect Pay" width={120} height={36} className="h-7 w-auto" />
          </Link>

          <div className="card p-8">
            <h1 className="text-2xl font-semibold text-white">Admin Sign in</h1>
            <p className="text-zinc-400 text-sm mt-2">
              Separate admin access for trading desk and system controls.
            </p>

            <form onSubmit={handleSubmit} className="mt-8 space-y-5">
              <div>
                <label htmlFor="email" className="label-dcp">Email</label>
                <input
                  id="email"
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className="input w-full"
                  required
                />
              </div>
              <div>
                <label htmlFor="password" className="label-dcp">Password</label>
                <input
                  id="password"
                  type="password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="input w-full"
                  placeholder="Admin password"
                  required
                />
              </div>

              {error ? <div className="dcp-error px-4 py-3 text-sm">{error}</div> : null}

              <button type="submit" disabled={loading} className="btn btn-primary w-full">
                {loading ? 'Signing in…' : 'Admin Sign in'}
              </button>
            </form>

            <div className="mt-6 text-center text-sm text-zinc-500">
              <Link href="/login" className="text-dcp-teal hover:underline">
                ← Back to merchant login
              </Link>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
