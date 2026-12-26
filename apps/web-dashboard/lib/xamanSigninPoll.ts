export const XAMAN_SIGNIN_POLL_INTERVAL_MS = 4000;
export const XAMAN_SIGNIN_POLL_MAX_TRANSIENT_FAILURES = 5;

const TERMINAL_STATUSES = new Set([401, 403, 404, 410]);

export function isTerminalXamanSigninPollStatus(status: number): boolean {
  return TERMINAL_STATUSES.has(status);
}

export function isTransientXamanSigninPollFailure(opts: {
  status?: number;
  networkError?: boolean;
}): boolean {
  if (opts.networkError) return true;
  return opts.status === 502;
}

export function nextXamanSigninPollFailureState(opts: {
  consecutiveTransientFailures: number;
  status?: number;
  networkError?: boolean;
}): { retry: boolean; consecutiveTransientFailures: number } {
  if (isTransientXamanSigninPollFailure(opts)) {
    const consecutiveTransientFailures = opts.consecutiveTransientFailures + 1;
    return {
      consecutiveTransientFailures,
      retry: consecutiveTransientFailures < XAMAN_SIGNIN_POLL_MAX_TRANSIENT_FAILURES,
    };
  }
  return { consecutiveTransientFailures: 0, retry: false };
}
