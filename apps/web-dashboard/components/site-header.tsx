'use client';

import Image from 'next/image';
import Link from 'next/link';
import { getStoredApiKey } from '@/lib/auth';
import { HEADER_NAV, MERCHANT_LINKS } from '@/lib/traderCopy';
import { useEffect, useState } from 'react';

export function SiteHeader() {
  const [merchantLoggedIn, setMerchantLoggedIn] = useState(false);

  useEffect(() => {
    setMerchantLoggedIn(!!getStoredApiKey());
  }, []);

  return (
    <header className="dcp-header sticky top-0 z-50">
      <div className="max-w-7xl mx-auto px-6 h-[4.5rem] flex items-center justify-between">
        <Link href="/" className="flex items-center gap-4 hover:opacity-90 transition-opacity">
          <Image
            src="/brand/dcp-icon.png"
            alt="Direct Connect Pay"
            width={44}
            height={44}
            className="rounded-xl shadow-lg shadow-[rgba(78,205,196,0.25)]"
            priority
          />
          <Image
            src="/brand/dcp-logo-100.png"
            alt="Direct Connect Pay"
            width={130}
            height={40}
            className="h-7 w-auto brightness-110 hidden sm:block"
            priority
          />
        </Link>

        <nav className="flex items-center gap-3 text-sm">
          <Link href={HEADER_NAV.desk.href} className="text-zinc-300 hover:text-dcp-teal transition-colors font-medium">
            {HEADER_NAV.desk.label}
          </Link>
          <Link href={HEADER_NAV.join.href} className="hidden sm:inline text-zinc-300 hover:text-dcp-teal transition-colors font-medium">
            {HEADER_NAV.join.label}
          </Link>
          {merchantLoggedIn ? (
            <Link href={MERCHANT_LINKS.dashboard.href} className="text-zinc-400 hover:text-dcp-teal transition-colors">
              {MERCHANT_LINKS.dashboard.label}
            </Link>
          ) : null}
          <Link href={HEADER_NAV.signIn.href} className="text-dcp-teal hover:text-dcp-cyan transition-colors font-medium">
            {HEADER_NAV.signIn.label}
          </Link>
          <Link href={HEADER_NAV.getStarted.href} className="btn btn-primary text-sm py-2 px-4">
            {HEADER_NAV.getStarted.label}
          </Link>
        </nav>
      </div>
    </header>
  );
}
