'use client';

import Image from 'next/image';
import Link from 'next/link';
import { clearSession, getStoredMerchantName } from '@/lib/auth';
import { useRouter } from 'next/navigation';
import { useEffect, useState, useRef } from 'react';

const API_ORIGIN =
  process.env.NEXT_PUBLIC_API_ORIGIN ||
  (process.env.NEXT_PUBLIC_API_URL
    ? process.env.NEXT_PUBLIC_API_URL.replace(/\/v1\/?$/, '')
    : '');

interface AppHeaderProps {
  subtitle?: string;
  active?: 'dashboard' | 'settings' | 'admin';
}

export function AppHeader({ subtitle = 'MERCHANT DASHBOARD', active = 'dashboard' }: AppHeaderProps) {
  const router = useRouter();
  const [merchantName, setMerchantName] = useState<string | null>(null);
  const [profileOpen, setProfileOpen] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [profile, setProfile] = useState<any>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const isAdmin = active === 'admin';

  useEffect(() => {
    setMerchantName(getStoredMerchantName());
    if (isAdmin) {
      fetch('/api/v1/user/preferences', {
        headers: { 'x-admin-key': process.env.NEXT_PUBLIC_ADMIN_API_KEY || '' },
      })
        .then(r => r.ok ? r.json() : null)
        .then(setProfile)
        .catch(() => {});
    }
  }, [isAdmin]);

  useEffect(() => {
    function onClick(e: MouseEvent) {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) setProfileOpen(false);
    }
    document.addEventListener('mousedown', onClick);
    return () => document.removeEventListener('mousedown', onClick);
  }, []);

  function signOut() {
    clearSession();
    router.push(isAdmin ? '/admin/login' : '/login');
  }

  const linkClass = (key: AppHeaderProps['active']) =>
    key === active
      ? 'text-dcp-cyan font-medium'
      : 'text-dcp-teal hover:text-dcp-cyan transition-colors font-medium';

  const displayName = profile?.email?.split('@')[0] || merchantName || 'Admin';

  const adminLinks = (
    <>
      <Link href="/admin" className={linkClass('admin')} onClick={() => setMobileOpen(false)}>Desk</Link>
      <Link href="/admin/settings" className="text-dcp-teal hover:text-dcp-cyan transition-colors font-medium" onClick={() => setMobileOpen(false)}>Settings</Link>
      <Link href="/admin/users" className="text-dcp-teal hover:text-dcp-cyan transition-colors font-medium" onClick={() => setMobileOpen(false)}>Users</Link>
      <Link href="/admin/data" className="text-dcp-teal hover:text-dcp-cyan transition-colors font-medium" onClick={() => setMobileOpen(false)}>Data</Link>
    </>
  );

  return (
    <header className="dcp-header sticky top-0 z-50">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 h-[4.5rem] flex items-center justify-between">
        <Link href={isAdmin ? '/admin' : '/dashboard'} className="flex items-center gap-3 sm:gap-4 hover:opacity-90 transition-opacity">
          <Image
            src="/brand/dcp-icon.png"
            alt="Direct Connect Pay"
            width={40}
            height={40}
            className="rounded-xl shadow-lg shadow-[rgba(78,205,196,0.25)] sm:w-12 sm:h-12"
            priority
          />
          <div className="hidden sm:block">
            <Image
              src="/brand/dcp-logo-100.png"
              alt="Direct Connect Pay"
              width={140}
              height={42}
              className="h-8 w-auto brightness-110"
              priority
            />
            <div className="text-[11px] text-dcp-teal font-medium tracking-widest -mt-0.5">
              {subtitle}
              {merchantName && !isAdmin ? ` · ${merchantName}` : ''}
            </div>
          </div>
          <span className="sm:hidden text-sm font-semibold text-dcp-cyan">DCP</span>
        </Link>

        <div className="hidden md:flex items-center gap-4 text-sm">
          {!isAdmin && (
            <>
              <Link href="/dashboard" className={linkClass('dashboard')}>Invoices</Link>
              <Link href="/settings" className={linkClass('settings')}>Settings</Link>
            </>
          )}
          {isAdmin && adminLinks}
          {!isAdmin && <Link href="/admin" className={linkClass('admin')}>Admin</Link>}
          {API_ORIGIN ? (
            <a
              href={`${API_ORIGIN}/docs`}
              target="_blank"
              rel="noopener noreferrer"
              className="text-dcp-teal hover:text-dcp-cyan transition-colors font-medium"
            >
              API Docs →
            </a>
          ) : null}
          <div className="h-3 w-px bg-zinc-700" />

          <div className="relative" ref={menuRef}>
            <button
              type="button"
              onClick={() => setProfileOpen(o => !o)}
              className="text-xs text-dcp-teal hover:text-dcp-cyan transition-colors flex items-center gap-1"
            >
              {displayName}
              <span className="text-[10px]">{profileOpen ? '▲' : '▼'}</span>
            </button>
            {profileOpen && (
              <div className="absolute right-0 mt-2 w-64 bg-black/90 border border-cyan-900/50 rounded-xl p-3 text-xs text-cyan-100 shadow-xl z-50">
                <div className="font-medium text-cyan-300 mb-2">{profile?.email || 'Cortlandblackstone@gmail.com'}</div>
                <div className="space-y-1 text-cyan-200/70 mb-3">
                  <div>Role: admin</div>
                  <div>Notifications: {profile?.notificationsEnabled ? 'On' : 'Off'}</div>
                  <div>Goal: +{profile?.goalXrp ?? 20} XRP</div>
                  <div>Risk: {profile?.riskLevel ?? 3}</div>
                </div>
                {isAdmin && (
                  <div className="border-t border-cyan-900/40 pt-2 mb-2 space-y-1">
                    <Link href="/admin/settings" className="block text-cyan-300 hover:text-cyan-100" onClick={() => setProfileOpen(false)}>Settings</Link>
                    <Link href="/admin/users" className="block text-cyan-300 hover:text-cyan-100" onClick={() => setProfileOpen(false)}>Users</Link>
                    <Link href="/admin/data" className="block text-cyan-300 hover:text-cyan-100" onClick={() => setProfileOpen(false)}>App Data</Link>
                  </div>
                )}
                <button type="button" onClick={signOut} className="w-full text-left text-zinc-400 hover:text-zinc-200">
                  Sign out
                </button>
              </div>
            )}
          </div>
        </div>

        <button
          type="button"
          className="md:hidden text-dcp-teal text-xl px-2"
          onClick={() => setMobileOpen(o => !o)}
          aria-label="Menu"
        >
          {mobileOpen ? '✕' : '☰'}
        </button>
      </div>

      {mobileOpen && (
        <div className="md:hidden bg-black/95 border-t border-cyan-900/40 px-4 py-3 space-y-3 text-sm">
          {isAdmin ? adminLinks : (
            <>
              <Link href="/dashboard" className="block text-dcp-teal" onClick={() => setMobileOpen(false)}>Invoices</Link>
              <Link href="/settings" className="block text-dcp-teal" onClick={() => setMobileOpen(false)}>Settings</Link>
              <Link href="/admin" className="block text-dcp-teal" onClick={() => setMobileOpen(false)}>Admin</Link>
            </>
          )}
          <div className="border-t border-cyan-900/40 pt-3">
            <div className="text-cyan-300 text-xs mb-2">{profile?.email || displayName}</div>
            <button type="button" onClick={signOut} className="text-xs text-zinc-400">Sign out</button>
          </div>
        </div>
      )}
    </header>
  );
}
