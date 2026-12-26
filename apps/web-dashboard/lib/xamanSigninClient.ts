import {
  nextXamanSigninPollFailureState,
} from '@/lib/xamanSigninPoll';
import {
  clearPendingXamanSignin,
  persistPendingXamanSignin,
  type PendingXamanSignin,
} from '@/lib/xamanSigninPersist';
import { writeLocalMember, type LocalMember } from '@/lib/memberClientSession';
import { browserLocalStorage, browserSessionStorage } from '@/lib/browserMemberStorage';

export async function startXamanSignin(email: string, wallet: string): Promise<PendingXamanSignin> {
  const res = await fetch('/api/v1/public/auth/signin', {
    method: 'POST',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, wallet }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || 'Could not start Xaman sign-in.');
  const pending: PendingXamanSignin = {
    uuid: typeof data.uuid === 'string' ? data.uuid : '',
    url: typeof data.url === 'string' ? data.url : null,
    qr: typeof data.qr === 'string' ? data.qr : null,
  };
  persistPendingXamanSignin(browserSessionStorage(), pending);
  return pending;
}

export async function pollXamanSigninOnce(
  uuid: string,
  consecutiveTransientFailures: number,
): Promise<
  | { kind: 'pending' }
  | { kind: 'retry'; consecutiveTransientFailures: number }
  | { kind: 'signed'; member: LocalMember | null }
  | { kind: 'error'; message: string; consecutiveTransientFailures: number }
> {
  try {
    const res = await fetch('/api/v1/public/auth/signin?uuid=' + encodeURIComponent(uuid), {
      credentials: 'include',
    });
    const data = await res.json().catch(() => ({}));
    if (data.pending) return { kind: 'pending' };
    if (!res.ok) {
      const next = nextXamanSigninPollFailureState({
        consecutiveTransientFailures,
        status: res.status,
      });
      if (next.retry) return { kind: 'retry', consecutiveTransientFailures: next.consecutiveTransientFailures };
      return {
        kind: 'error',
        message: data.error || 'Xaman sign-in failed.',
        consecutiveTransientFailures: next.consecutiveTransientFailures,
      };
    }
    const member = data.member && typeof data.member === 'object' ? data.member as LocalMember : null;
    if (member) writeLocalMember(browserLocalStorage(), member);
    clearPendingXamanSignin(browserSessionStorage());
    return { kind: 'signed', member };
  } catch {
    const next = nextXamanSigninPollFailureState({
      consecutiveTransientFailures,
      networkError: true,
    });
    if (next.retry) return { kind: 'retry', consecutiveTransientFailures: next.consecutiveTransientFailures };
    return {
      kind: 'error',
      message: 'Could not check the Xaman sign-in.',
      consecutiveTransientFailures: next.consecutiveTransientFailures,
    };
  }
}

export function finishXamanSigninToAuto(): void {
  window.location.assign('/auto');
}
