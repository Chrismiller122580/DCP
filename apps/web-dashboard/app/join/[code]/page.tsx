'use client';

import { useParams } from 'next/navigation';
import { JoinDesk } from '@/components/join-desk';

export default function JoinCodePage() {
  const params = useParams<{ code: string }>();
  return <JoinDesk codeParam={String(params.code || '')} />;
}
