'use client';

import Image from 'next/image';
import Link from 'next/link';
import { clearSession, getStoredMerchantName } from '@/lib/auth';
import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';

interface AppHeaderProps {
  subtitle?: string;
  active?: 'dashboard' | 'settings' | 'admin';
  merchantsToggle?: { show: boolean; onToggle: () => void };
}

export function AppHeader({ subtitle = 'MERCHANT DASHBOARD', active = 'dashboard', merchantsToggle }: AppHeaderProps) {
  const router = useRouter();
  const [merchantName, setMerchantName] = useState<string | null>(null);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [profile, setProfile] = useState<any>(null);
  const isAdmin = active === 'admin';

  useEffect(() => {
    setMerchantName(getStoredMerchantName());
    if (isAdmin) {
      fetch('/api/v1/user/preferences', {
        headers: { 'authorization': 'Bearer ' + (typeof window !== 'undefined' ? localStorage.getItem('adminToken') || '' : '') },
      })
        .then(r => r.ok ? r.json() : null)
        .then(setProfile)
        .catch(() => {});
    }
  }, [isAdmin]);

  function signOut() {
    clearSession();
    router.push(isAdmin ? '/admin/login' : '/login');
  }

  const displayName = profile?.email?.split('@')[0] || merchantName || 'Admin';

  const nav = isAdmin
    ? [
        { href: '/admin', label: 'Desk' },
        { href: '/admin/settings', label: 'Settings' },
        { href: '/admin/users', label: 'Users' },
        { href: '/admin/data', label: 'Data' },
        { href: '/admin/profile', label: 'Profile' },
      ]
    : [
        { href: '/dashboard', label: 'Invoices' },
        { href: '/settings', label: 'Settings' },
        { href: '/admin', label: 'Admin' },
      ];

  return (
    <header className="dcp-header sticky top-0 z-50">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 h-[4.5rem] flex items-center justify-between">
        <Link href={isAdmin ? '/admin' : '/dashboard'} className="flex items-center gap-3">
          <Image src="/brand/dcp-icon.png" alt="DCP" width={40} height={40} className="rounded-xl" priority />
          <span className="text-sm font-semibold text-dcp-cyan sm:hidden">DCP</span>
          <div className="hidden sm:block">
            <Image src="/brand/dcp-logo-100.png" alt="DCP" width={140} height={42} className="h-8 w-auto" priority />
            <div className="text-[11px] text-dcp-teal tracking-widest -mt-0.5">{subtitle}</div>
          </div>
        </Link>

        <nav className="hidden md:flex items-center gap-4 text-sm">
          {nav.map(item => (
            <Link key={item.href} href={item.href} className="text-dcp-teal hover:text-dcp-cyan">{item.label}</Link>
          ))}
          {merchantsToggle && (
            <button
              type="button"
              onClick={merchantsToggle.onToggle}
              className="text-dcp-teal hover:text-dcp-cyan text-sm"
            >
              {merchantsToggle.show ? 'Hide' : 'Show'} Merchant & API
            </button>
          )}
          <button type="button" onClick={signOut} className="text-xs text-zinc-400">{displayName}</button>
        </nav>

        <button
          type="button"
          className="md:hidden text-dcp-cyan text-2xl px-3 py-1"
          onClick={() => setMobileOpen(o => !o)}
          aria-label="Menu"
        >
          {mobileOpen ? '\u2715' : '\u2630'}
        </button>
      </div>

      {mobileOpen && (
        <nav className="md:hidden bg-black border-t border-cyan-900/50 px-4 py-2">
          {nav.map(item => (
            <Link
              key={item.href}
              href={item.href}
              onClick={() => setMobileOpen(false)}
              className="block py-3 border-b border-cyan-900/30 text-dcp-cyan text-base"
            >
              {item.label}
            </Link>
          ))}
          {merchantsToggle && (
            <button
              type="button"
              onClick={() => { merchantsToggle.onToggle(); setMobileOpen(false); }}
              className="block w-full text-left py-3 border-b border-cyan-900/30 text-dcp-cyan text-base"
            >
              {merchantsToggle.show ? 'Hide' : 'Show'} Merchant & API
            </button>
          )}
          <button type="button" onClick={signOut} className="block w-full text-left py-3 text-zinc-400 text-sm">
            Sign out ({displayName})
          </button>
        </nav>
      )}
    </header>
  );
}
