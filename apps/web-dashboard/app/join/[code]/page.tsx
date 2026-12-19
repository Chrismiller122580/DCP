'use client';

import { useParams, useRouter } from 'next/navigation';
import { useEffect } from 'react';

export default function JoinCodePage() {
  const params = useParams<{ code: string }>();
  const router = useRouter();
  useEffect(() => {
    const code = String(params.code || '').toUpperCase();
    router.replace(code ? '/trade?ref=' + encodeURIComponent(code) : '/trade');
  }, [params.code, router]);
  return <div className="min-h-screen text-white p-8">Opening your invite…</div>;
}
