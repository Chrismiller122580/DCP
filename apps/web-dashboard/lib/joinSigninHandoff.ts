export type JoinHandoffInput = {
  ok: boolean;
  status: number;
  code?: string | null;
  error?: string | null;
  email: string;
  wallet: string;
};

export type JoinHandoff =
  | { action: 'start-signin'; email: string; wallet: string; reason: 'created' | 'existing' }
  | { action: 'error'; message: string };

export function joinRequiresXamanSignin(result: Pick<JoinHandoffInput, 'ok' | 'status' | 'code'>): boolean {
  if (result.ok) return true;
  return result.status === 401 && String(result.code || '') === 'SIGNIN_REQUIRED';
}

export function nextJoinHandoff(result: JoinHandoffInput): JoinHandoff {
  const email = String(result.email || '').trim().toLowerCase();
  const wallet = String(result.wallet || '').trim();
  if (joinRequiresXamanSignin(result)) {
    if (!email || !wallet) {
      return { action: 'error', message: 'Enter the email and Xaman address for this desk.' };
    }
    return {
      action: 'start-signin',
      email,
      wallet,
      reason: result.ok ? 'created' : 'existing',
    };
  }
  return {
    action: 'error',
    message: String(result.error || 'Could not open the desk.'),
  };
}

export function joinResponseSetsMemberSession(setCookieHeader: string | null | undefined): boolean {
  return /(?:^|,\s*)dcp_member_session=/i.test(String(setCookieHeader || ''));
}
