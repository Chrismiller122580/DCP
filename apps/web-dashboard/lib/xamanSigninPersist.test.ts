import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  clearPendingXamanSignin,
  isXamanPayloadUuid,
  loginPathWithSignin,
  loginPathWithoutSignin,
  pathWithSignin,
  persistPendingXamanSignin,
  shouldAutoOpenXamanSignin,
  PENDING_XAMAN_SIGNIN_KEY,
  readPendingXamanSignin,
  readSigninUuidFromSearch,
  resolvePendingXamanSignin,
} from './xamanSigninPersist';

const UUID = '11111111-2222-3333-4444-555555555555';
const OTHER = 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee';

function memoryStorage(initial?: Record<string, string>) {
  const data = new Map<string, string>(Object.entries(initial || {}));
  return {
    getItem(key: string) {
      return data.has(key) ? data.get(key)! : null;
    },
    setItem(key: string, value: string) {
      data.set(key, value);
    },
    removeItem(key: string) {
      data.delete(key);
    },
    data,
  };
}

describe('Xaman SignIn persistence helpers', () => {
  it('accepts payload UUIDs and rejects malformed query values', () => {
    assert.equal(isXamanPayloadUuid(UUID), true);
    assert.equal(isXamanPayloadUuid('not-a-uuid'), false);
    assert.equal(readSigninUuidFromSearch('?signin=' + UUID), UUID);
    assert.equal(readSigninUuidFromSearch('signin=' + UUID + '&x=1'), UUID);
    assert.equal(readSigninUuidFromSearch('?signin=javascript:alert(1)'), null);
  });

  it('persists uuid, Xaman url, and QR, then restores them from sessionStorage', () => {
    const storage = memoryStorage();
    persistPendingXamanSignin(storage, {
      uuid: UUID,
      url: 'https://xumm.app/sign/' + UUID,
      qr: 'https://xumm.app/qr.png',
    });
    assert.deepEqual(readPendingXamanSignin(storage), {
      uuid: UUID,
      url: 'https://xumm.app/sign/' + UUID,
      qr: 'https://xumm.app/qr.png',
    });
  });

  it('resumes from ?signin= when sessionStorage is empty', () => {
    const pending = resolvePendingXamanSignin({
      search: '?signin=' + UUID,
      storage: memoryStorage(),
    });
    assert.deepEqual(pending, { uuid: UUID, url: null, qr: null });
  });

  it('prefers the URL uuid over a different stored SignIn', () => {
    const storage = memoryStorage();
    persistPendingXamanSignin(storage, {
      uuid: OTHER,
      url: 'https://xumm.app/sign/' + OTHER,
      qr: null,
    });
    const pending = resolvePendingXamanSignin({
      search: '?signin=' + UUID,
      storage,
    });
    assert.deepEqual(pending, { uuid: UUID, url: null, qr: null });
  });

  it('restores stored Xaman link and QR when the URL uuid matches', () => {
    const storage = memoryStorage();
    persistPendingXamanSignin(storage, {
      uuid: UUID,
      url: 'https://xumm.app/sign/' + UUID,
      qr: 'https://xumm.app/qr.png',
    });
    const pending = resolvePendingXamanSignin({
      search: '?signin=' + UUID,
      storage,
    });
    assert.equal(pending?.url, 'https://xumm.app/sign/' + UUID);
    assert.equal(pending?.qr, 'https://xumm.app/qr.png');
  });

  it('clears stored SignIn state on completion, terminal error, or a new SignIn', () => {
    const storage = memoryStorage();
    persistPendingXamanSignin(storage, { uuid: UUID, url: 'https://xumm.app/sign/' + UUID, qr: null });
    clearPendingXamanSignin(storage);
    assert.equal(storage.getItem(PENDING_XAMAN_SIGNIN_KEY), null);
    persistPendingXamanSignin(storage, { uuid: OTHER, url: null, qr: null });
    assert.equal(readPendingXamanSignin(storage)?.uuid, OTHER);
  });

  it('builds and strips the login query param without dropping other params', () => {
    assert.equal(loginPathWithSignin(UUID), '/login?signin=' + UUID);
    assert.equal(loginPathWithoutSignin('/login', '?signin=' + UUID), '/login');
    assert.equal(loginPathWithoutSignin('/login', '?signin=' + UUID + '&merchant=1'), '/login?merchant=1');
  });

  it('keeps the referral query when persisting SignIn on /join', () => {
    assert.equal(pathWithSignin('/join/TRADE1', '', UUID), '/join/TRADE1?signin=' + UUID);
    assert.equal(pathWithSignin('/join', '?ref=TRADE1', UUID), '/join?ref=TRADE1&signin=' + UUID);
    assert.equal(loginPathWithoutSignin('/join', '?ref=TRADE1&signin=' + UUID), '/join?ref=TRADE1');
  });

  it('does not auto-open Xaman during SignIn', () => {
    assert.equal(shouldAutoOpenXamanSignin(), false);
  });
});
