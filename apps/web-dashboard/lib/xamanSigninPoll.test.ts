import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  isTerminalXamanSigninPollStatus,
  isTransientXamanSigninPollFailure,
  nextXamanSigninPollFailureState,
  XAMAN_SIGNIN_POLL_INTERVAL_MS,
  XAMAN_SIGNIN_POLL_MAX_TRANSIENT_FAILURES,
} from './xamanSigninPoll';

describe('Xaman SignIn poll helpers', () => {
  it('polls every 4 seconds', () => {
    assert.equal(XAMAN_SIGNIN_POLL_INTERVAL_MS, 4000);
  });

  it('treats 502 and network errors as transient', () => {
    assert.equal(isTransientXamanSigninPollFailure({ status: 502 }), true);
    assert.equal(isTransientXamanSigninPollFailure({ networkError: true }), true);
    assert.equal(isTransientXamanSigninPollFailure({ status: 401 }), false);
    assert.equal(isTransientXamanSigninPollFailure({ status: 503 }), false);
  });

  it('treats declined, mismatch, unknown, and expired polls as terminal', () => {
    assert.equal(isTerminalXamanSigninPollStatus(401), true);
    assert.equal(isTerminalXamanSigninPollStatus(403), true);
    assert.equal(isTerminalXamanSigninPollStatus(404), true);
    assert.equal(isTerminalXamanSigninPollStatus(410), true);
    assert.equal(isTerminalXamanSigninPollStatus(502), false);
  });

  it('retries consecutive 502 responses before giving up', () => {
    let consecutiveTransientFailures = 0;
    for (let attempt = 1; attempt < XAMAN_SIGNIN_POLL_MAX_TRANSIENT_FAILURES; attempt += 1) {
      const next = nextXamanSigninPollFailureState({ consecutiveTransientFailures, status: 502 });
      consecutiveTransientFailures = next.consecutiveTransientFailures;
      assert.equal(next.retry, true);
      assert.equal(consecutiveTransientFailures, attempt);
    }
    const last = nextXamanSigninPollFailureState({ consecutiveTransientFailures, status: 502 });
    assert.equal(last.retry, false);
    assert.equal(last.consecutiveTransientFailures, XAMAN_SIGNIN_POLL_MAX_TRANSIENT_FAILURES);
  });

  it('retries consecutive network errors before giving up', () => {
    let consecutiveTransientFailures = 0;
    for (let attempt = 1; attempt < XAMAN_SIGNIN_POLL_MAX_TRANSIENT_FAILURES; attempt += 1) {
      const next = nextXamanSigninPollFailureState({ consecutiveTransientFailures, networkError: true });
      consecutiveTransientFailures = next.consecutiveTransientFailures;
      assert.equal(next.retry, true);
    }
    const last = nextXamanSigninPollFailureState({ consecutiveTransientFailures, networkError: true });
    assert.equal(last.retry, false);
  });

  it('stops immediately on terminal poll errors', () => {
    for (const status of [401, 403, 404, 410]) {
      const next = nextXamanSigninPollFailureState({ consecutiveTransientFailures: 2, status });
      assert.equal(next.retry, false);
      assert.equal(next.consecutiveTransientFailures, 0);
    }
  });
});
