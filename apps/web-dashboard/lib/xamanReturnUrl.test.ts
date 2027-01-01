import { describe, it, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { publicRequestOrigin, xamanAutoReturnUrl, xamanSigninReturnUrl } from './xamanReturnUrl';

const originalAppUrl = process.env.NEXT_PUBLIC_APP_URL;

afterEach(() => {
  if (originalAppUrl === undefined) delete process.env.NEXT_PUBLIC_APP_URL;
  else process.env.NEXT_PUBLIC_APP_URL = originalAppUrl;
});

describe('Xaman SignIn return_url', () => {
  it('keeps the Xaman {id} placeholder unencoded', () => {
    const urls = xamanSigninReturnUrl('https://dcp-web-dashboard.vercel.app');
    assert.deepEqual(urls, {
      app: 'https://dcp-web-dashboard.vercel.app/login?signin={id}',
      web: 'https://dcp-web-dashboard.vercel.app/login?signin={id}',
    });
    assert.equal(urls?.app.includes('%7Bid%7D'), false);
  });

  it('rejects unsafe origins', () => {
    assert.equal(xamanSigninReturnUrl('javascript:alert(1)'), null);
    assert.equal(xamanSigninReturnUrl('not-a-url'), null);
    assert.equal(xamanSigninReturnUrl('https://user:pass@example.com'), null);
  });

  it('uses only the origin when a path is supplied', () => {
    assert.deepEqual(xamanSigninReturnUrl('https://dcp-web-dashboard.vercel.app/login'), {
      app: 'https://dcp-web-dashboard.vercel.app/login?signin={id}',
      web: 'https://dcp-web-dashboard.vercel.app/login?signin={id}',
    });
  });

  it('derives origin from the request URL', () => {
    delete process.env.NEXT_PUBLIC_APP_URL;
    const request = new Request('https://dcp-web-dashboard.vercel.app/api/v1/public/auth/signin');
    assert.equal(publicRequestOrigin(request), 'https://dcp-web-dashboard.vercel.app');
  });

  it('uses forwarded proto and host when the request URL is local', () => {
    delete process.env.NEXT_PUBLIC_APP_URL;
    const request = new Request('http://localhost:3000/api/v1/public/auth/signin', {
      headers: {
        host: 'localhost:3000',
        'x-forwarded-host': 'dcp-web-dashboard.vercel.app',
        'x-forwarded-proto': 'https',
      },
    });
    assert.equal(publicRequestOrigin(request), 'https://dcp-web-dashboard.vercel.app');
  });

  it('ignores a mismatched forwarded host when the request URL is already public', () => {
    delete process.env.NEXT_PUBLIC_APP_URL;
    const request = new Request('https://dcp-web-dashboard.vercel.app/api/v1/public/auth/signin', {
      headers: {
        host: 'dcp-web-dashboard.vercel.app',
        'x-forwarded-host': 'evil.example',
        'x-forwarded-proto': 'https',
      },
    });
    assert.equal(publicRequestOrigin(request), 'https://dcp-web-dashboard.vercel.app');
  });

  it('prefers NEXT_PUBLIC_APP_URL when it is a safe origin', () => {
    process.env.NEXT_PUBLIC_APP_URL = 'https://www.directconnectpay.com/app';
    const request = new Request('http://localhost:3000/api/v1/public/auth/signin');
    assert.equal(publicRequestOrigin(request), 'https://www.directconnectpay.com');
  });
});

describe('Xaman RegularKey return_url', () => {
  it('returns traders to /auto with the Xaman {id} placeholder unencoded', () => {
    const urls = xamanAutoReturnUrl('https://dcp-web-dashboard.vercel.app');
    assert.deepEqual(urls, {
      app: 'https://dcp-web-dashboard.vercel.app/auto?regularkey={id}',
      web: 'https://dcp-web-dashboard.vercel.app/auto?regularkey={id}',
    });
    assert.equal(urls?.app.includes('%7Bid%7D'), false);
  });

  it('rejects unsafe origins', () => {
    assert.equal(xamanAutoReturnUrl('javascript:alert(1)'), null);
    assert.equal(xamanAutoReturnUrl('https://user:pass@example.com'), null);
  });
});
