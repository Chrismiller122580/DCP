'use client';

import { usePathname, useRouter } from 'next/navigation';
import { useEffect, useState, type ReactNode } from 'react';
import { adminSessionToken } from '@/lib/adminSession';

export default function AdminLayout({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const isLogin = pathname === '/admin/login';
  const [ready, setReady] = useState(isLogin);

  useEffect(() => {
    if (isLogin) {
      setReady(true);
      return;
    }
    if (!adminSessionToken()) {
      router.replace('/admin/login');
      return;
    }
    setReady(true);
  }, [isLogin, router]);

  if (!ready) return null;
  return children;
}
