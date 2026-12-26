'use client';

import { usePathname, useRouter } from 'next/navigation';
import { useEffect, useState, type ReactNode } from 'react';
import { clearLegacyAdminToken } from '@/lib/adminSession';

export default function AdminLayout({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const isLogin = pathname === '/admin/login';
  const [ready, setReady] = useState(isLogin);

  useEffect(() => {
    clearLegacyAdminToken();
    if (isLogin) {
      setReady(true);
      return;
    }

    let cancelled = false;
    const check = async () => {
      try {
        const res = await fetch('/api/v1/admin/session', { credentials: 'same-origin' });
        if (cancelled) return;
        if (!res.ok) {
          setReady(false);
          router.replace('/admin/login');
          return;
        }
        setReady(true);
      } catch {
        if (cancelled) return;
        setReady(false);
        router.replace('/admin/login');
      }
    };

    check();
    const id = setInterval(check, 60_000);
    return () => {
      cancelled = true;
      clearInterval(id);
    };
  }, [isLogin, pathname, router]);

  if (!ready) return null;
  return children;
}
