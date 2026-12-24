'use client';

import Image from 'next/image';
import Link from 'next/link';
import { clearSession, getStoredMerchantName } from '@/lib/auth';
import { adminSessionToken } from '@/lib/adminSession';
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
    if (!isAdmin) return;
    let stop = false;
    const look = async () => {
      const [reasons, lines] = await Promise.all([
        fetch('/api/v1/trading/scan-reasons', { headers: { authorization: 'Bearer ' + adminSessionToken() } }).then(r => r.ok ? r.json() : []).catch(() => []),
        fetch('/api/v1/trading/lines', { headers: { authorization: 'Bearer ' + adminSessionToken() } }).then(r => r.ok ? r.json() : []).catch(() => []),
      ]);
      if (stop || !Array.isArray(reasons) || !Array.isArray(lines)) return;
      const held = new Set(lines.map((l: any) => String(l.token || '').toUpperCase()));
      const missing = [...new Set(reasons.map((r: any) => String(r.token || '').toUpperCase()).filter((t: string) => t && t !== 'XRP' && !held.has(t)))] as string[];
      let told: string[] = [];
      try { told = JSON.parse(localStorage.getItem('dcp-no-line') || '[]'); } catch {}
      const fresh = missing.filter(t => !told.includes(t));
      try { localStorage.setItem('dcp-no-line', JSON.stringify([...new Set([...told.filter(t => missing.includes(t)), ...fresh])])); } catch {}
      if (!fresh.length) return;
      const title = 'No trust line';
      const body = fresh.join(', ') + (fresh.length === 1 ? ' was researched and has no trust line.' : ' were researched and have no trust line.');
      try {
        const hist = JSON.parse(localStorage.getItem('dcp-notifs') || '[]');
        if (!(hist[0] && hist[0].title === title && hist[0].body === body)) {
          hist.unshift({ title, body, at: new Date().toISOString() });
          localStorage.setItem('dcp-notifs', JSON.stringify(hist.slice(0, 50)));
        }
      } catch {}
      if (typeof Notification !== 'undefined' && Notification.permission === 'granted') {
        new Notification(title, { body });
      }
    };
    look();
    const id = setInterval(look, 20000);
    return () => { stop = true; clearInterval(id); };
  }, [isAdmin]);

  useEffect(() => {
    setMerchantName(getStoredMerchantName());
    if (isAdmin) {
      fetch('/api/v1/user/preferences', {
        headers: { 'authorization': 'Bearer ' + adminSessionToken() },
      })
        .then(r => r.ok ? r.json() : null)
        .then(setProfile)
        .catch(() => {});
    }
  }, [isAdmin]);

  function signOut() {
    clearSession();
    if (isAdmin && typeof window !== 'undefined') localStorage.removeItem('adminToken');
    router.push(isAdmin ? '/admin/login' : '/login');
  }

  const displayName = profile?.email?.split('@')[0] || merchantName || 'Admin';

  const nav = isAdmin
    ? [
        { href: '/admin', label: 'Desk' },
        { href: '/admin/settings', label: 'Settings' },
        { href: '/admin/users', label: 'Users' },
        { href: '/admin/members', label: 'Members' },
        { href: '/admin/data', label: 'Data' },
        { href: '/admin/profile', label: 'Profile' },
    { href: '/admin/notifications', label: 'Notifications' },
      ]
    : [
        { href: '/dashboard', label: 'Invoices' },
        { href: '/settings', label: 'Settings' },
        { href: '/admin', label: 'Admin' },
      ];

  return (
    <>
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

    </header>

    {mobileOpen && (
      <>
        <div className="fixed inset-0 bg-black/70 z-[60] md:hidden" onClick={() => setMobileOpen(false)} />
        <nav className="fixed top-0 right-0 h-full w-72 bg-slate-900 z-[70] md:hidden flex flex-col shadow-2xl">
          <div className="flex justify-between items-center p-4 border-b border-cyan-900/50">
            <span className="text-cyan-100 font-medium">Menu</span>
            <button onClick={() => setMobileOpen(false)} className="text-cyan-300 text-3xl leading-none">&times;</button>
          </div>
          <div className="flex-1 px-4 py-2 overflow-y-auto">
            {nav.map(item => (
              <Link
                key={item.href}
                href={item.href}
                onClick={() => setMobileOpen(false)}
                className="block py-4 border-b border-cyan-900/30 text-cyan-100 text-lg"
              >
                {item.label}
              </Link>
            ))}
            {merchantsToggle && (
              <button
                type="button"
                onClick={() => { merchantsToggle.onToggle(); setMobileOpen(false); }}
                className="block w-full text-left py-4 border-b border-cyan-900/30 text-cyan-100 text-lg"
              >
                {merchantsToggle.show ? 'Hide' : 'Show'} Merchant & API
              </button>
            )}
          </div>
          <button type="button" onClick={signOut} className="p-4 text-left text-zinc-400 text-base border-t border-cyan-900/30">
            Sign out ({displayName})
          </button>
        </nav>
      </>
    )}
    </>
  );
}
