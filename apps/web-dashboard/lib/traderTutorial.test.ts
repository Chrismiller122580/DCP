import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  isTutorialDismissed,
  setTutorialDismissed,
  shouldShowTraderTutorial,
  tutorialDismissStorageKey,
  tutorialMemberKey,
} from './traderTutorial';

function memoryStorage(initial: Record<string, string> = {}) {
  const data = { ...initial };
  return {
    getItem(key: string) {
      return Object.prototype.hasOwnProperty.call(data, key) ? data[key] : null;
    },
    setItem(key: string, value: string) {
      data[key] = value;
    },
    removeItem(key: string) {
      delete data[key];
    },
    snapshot() {
      return { ...data };
    },
  };
}

describe('trader tutorial gating', () => {
  it('hides the walkthrough until a trader is signed in', () => {
    assert.equal(shouldShowTraderTutorial({ signedIn: false, dismissed: false }), false);
    assert.equal(shouldShowTraderTutorial({ signedIn: false, dismissed: true }), false);
  });

  it('shows the walkthrough after login until the trader dismisses it', () => {
    assert.equal(shouldShowTraderTutorial({ signedIn: true, dismissed: false }), true);
    assert.equal(shouldShowTraderTutorial({ signedIn: true, dismissed: true }), false);
  });
});

describe('trader tutorial dismissal', () => {
  it('keys dismissal by member id', () => {
    assert.equal(tutorialMemberKey({ id: 'abc123', email: 'a@example.com', wallet: 'rWallet' }), 'abc123');
    assert.equal(tutorialDismissStorageKey('abc123'), 'dcp-trader-tutorial-dismissed:abc123');
  });

  it('falls back to email and wallet when an older session has no member id', () => {
    assert.equal(
      tutorialMemberKey({ email: 'Trader@Example.com', wallet: 'rHb9CJAWyB4rj91VRWn96DkukG4bwdtyTh' }),
      'trader@example.com:rHb9CJAWyB4rj91VRWn96DkukG4bwdtyTh',
    );
  });

  it('persists hide and show again per member', () => {
    const storage = memoryStorage();
    const first = tutorialMemberKey({ id: 'member-a' });
    const second = tutorialMemberKey({ id: 'member-b' });

    assert.equal(isTutorialDismissed(storage, first), false);
    setTutorialDismissed(storage, first, true);
    assert.equal(isTutorialDismissed(storage, first), true);
    assert.equal(isTutorialDismissed(storage, second), false);

    setTutorialDismissed(storage, first, false);
    assert.equal(isTutorialDismissed(storage, first), false);
    assert.deepEqual(storage.snapshot(), {});
  });
});
