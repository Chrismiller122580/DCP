'use client';

import Image from 'next/image';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useState, type FormEvent } from 'react';
import { apiFetch } from '@/lib/api';
import { saveSession } from '@/lib/auth';

export default function LoginPage() {
  const router = useRouter();
  const [email, setEmail] = useState('');
  const [wallet, setWallet] = useState('');
  const [apiKey, setApiKey] = useState('');
  const [merchant, setMerchant] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const saved = localStorage.getItem('dcp-member');
    if (saved) router.replace('/trade');
  }, [router]);

  async function openDesk(e: FormEvent) {
    e.preventDefault();
    setLoading(true);
    setError(null);
    try {
      const res = await fetch('/api/v1/public/join', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ login: true, email, wallet }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not open the desk.');
      localStorage.setItem('dcp-member', JSON.stringify(data.member));
      router.push('/trade');
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Could not open the desk.');
    } finally {
      setLoading(false);
    }
  }

  async function merchantLogin(e: FormEvent) {
    e.preventDefault();
    setLoading(true);
    setError(null);
    try {
      const row = await apiFetch('/v1/merchants/me', { apiKey: apiKey.trim() });
      saveSession(apiKey.trim(), row.name);
      router.push('/dashboard');
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Invalid API key';
      setError(msg.includes('401') ? 'Invalid API key. Check it or finish merchant onboarding.' : msg);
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
            <h1 className="text-2xl font-semibold text-white">{merchant ? 'Merchant sign in' : 'Sign in'}</h1>
            <p className="text-zinc-400 text-sm mt-2">
              {merchant
                ? 'Enter the API key from merchant onboarding.'
                : 'Use the email and the Xaman address on your desk.'}
            </p>

            {!merchant ? (
              <form onSubmit={openDesk} className="mt-8 space-y-5">
                <div>
                  <label htmlFor="email" className="label-dcp">Email</label>
                  <input id="email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} className="input w-full text-sm" placeholder="you@email.com" required autoComplete="email" />
                </div>
                <div>
                  <label htmlFor="wallet" className="label-dcp">Xaman address</label>
                  <input id="wallet" value={wallet} onChange={(e) => setWallet(e.target.value.trim())} className="input w-full mono text-sm" placeholder="r..." required autoComplete="off" />
                </div>
                {error ? <div className="dcp-error px-4 py-3 text-sm">{error}</div> : null}
                <button type="submit" disabled={loading} className="btn btn-primary w-full">
                  {loading ? 'Opening…' : 'Open my desk'}
                </button>
              </form>
            ) : (
              <form onSubmit={merchantLogin} className="mt-8 space-y-5">
                <div>
                  <label htmlFor="apiKey" className="label-dcp">API key</label>
                  <input id="apiKey" type="password" value={apiKey} onChange={(e) => setApiKey(e.target.value)} className="input w-full mono text-sm" placeholder="dcp_..." required autoComplete="off" />
                </div>
                {error ? <div className="dcp-error px-4 py-3 text-sm">{error}</div> : null}
                <button type="submit" disabled={loading} className="btn btn-primary w-full">
                  {loading ? 'Verifying…' : 'Sign in'}
                </button>
              </form>
            )}

            <div className="mt-6 flex justify-center gap-4 text-xs text-zinc-600">
              <Link href="/terms" className="hover:text-dcp-teal">Terms</Link>
              <Link href="/privacy" className="hover:text-dcp-teal">Privacy</Link>
              <Link href="/domains" className="hover:text-dcp-teal">Domains</Link>
            </div>

            <div className="mt-4 pt-4 border-t border-zinc-800 text-center text-sm text-zinc-500 space-y-3">
              {!merchant && (
                <p>
                  New here?{' '}
                  <Link href="/trade" className="text-dcp-teal hover:underline">Open a desk</Link>
                </p>
              )}
              <p>
                <button type="button" className="text-dcp-teal hover:underline text-xs" onClick={() => { setMerchant((v) => !v); setError(null); }}>
                  {merchant ? 'Trader sign in' : 'Merchant API key'}
                </button>
              </p>
              <p>
                <Link href="/admin/login" className="text-dcp-teal hover:underline text-xs">Admin login</Link>
              </p>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
