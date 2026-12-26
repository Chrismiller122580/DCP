import { describe, it, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { createXamanPayload, getXamanPayload, setXamanFetchForTests } from './xaman';

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
}

describe('getXamanPayload error reporting', () => {
  afterEach(() => {
    setXamanFetchForTests(null);
  });

  it('includes the Xaman HTTP status when the error message is present', async () => {
    setXamanFetchForTests(async () => jsonResponse({ error: { message: 'Too many requests' } }, 429));
    const result = await getXamanPayload({ key: 'k', secret: 's', uuid: 'abc' });
    assert.equal(result.ok, false);
    if (result.ok) return;
    assert.match(result.error, /Too many requests/);
    assert.match(result.error, /HTTP 429/);
  });

  it('includes the Xaman HTTP status when the error message is missing', async () => {
    setXamanFetchForTests(async () => jsonResponse({}, 503));
    const result = await getXamanPayload({ key: 'k', secret: 's', uuid: 'abc' });
    assert.equal(result.ok, false);
    if (result.ok) return;
    assert.match(result.error, /Could not read the Xaman request/);
    assert.match(result.error, /HTTP 503/);
  });

  it('distinguishes a missing payload from a server error by status code', async () => {
    setXamanFetchForTests(async () => jsonResponse({ error: { reference: 'not-found' } }, 404));
    const missing = await getXamanPayload({ key: 'k', secret: 's', uuid: 'missing' });
    assert.equal(missing.ok, false);
    if (missing.ok) return;
    assert.match(missing.error, /not-found/);
    assert.match(missing.error, /HTTP 404/);

    setXamanFetchForTests(async () => jsonResponse({ error: { message: 'upstream failed' } }, 500));
    const failed = await getXamanPayload({ key: 'k', secret: 's', uuid: 'abc' });
    assert.equal(failed.ok, false);
    if (failed.ok) return;
    assert.match(failed.error, /upstream failed/);
    assert.match(failed.error, /HTTP 500/);
  });

  it('still returns payload status on success', async () => {
    setXamanFetchForTests(async () => jsonResponse({
      meta: { signed: true, resolved: true, expired: false },
      response: { account: 'rHb9CJAWyB4rj91VRWn96DkukG4bwdtyTh', hex: 'DEADBEEF' },
    }));
    const result = await getXamanPayload({ key: 'k', secret: 's', uuid: 'abc' });
    assert.equal(result.ok, true);
    if (!result.ok) return;
    assert.equal(result.status.signed, true);
    assert.equal(result.status.account, 'rHb9CJAWyB4rj91VRWn96DkukG4bwdtyTh');
  });
});

describe('createXamanPayload return_url', () => {
  afterEach(() => {
    setXamanFetchForTests(null);
  });

  it('sends identical app and web return URLs with the {id} placeholder', async () => {
    let posted: any = null;
    setXamanFetchForTests(async (_input, init) => {
      posted = JSON.parse(String(init?.body || '{}'));
      return jsonResponse({
        uuid: '11111111-2222-3333-4444-555555555555',
        next: { always: 'https://xumm.app/sign/11111111-2222-3333-4444-555555555555' },
      });
    });
    const created = await createXamanPayload({
      key: 'k',
      secret: 's',
      txjson: { TransactionType: 'SignIn' },
      returnUrl: {
        app: 'https://dcp-web-dashboard.vercel.app/login?signin={id}',
        web: 'https://dcp-web-dashboard.vercel.app/login?signin={id}',
      },
    });
    assert.equal(created.ok, true);
    assert.deepEqual(posted.options.return_url, {
      app: 'https://dcp-web-dashboard.vercel.app/login?signin={id}',
      web: 'https://dcp-web-dashboard.vercel.app/login?signin={id}',
    });
  });

  it('omits return_url when the caller does not provide one', async () => {
    let posted: any = null;
    setXamanFetchForTests(async (_input, init) => {
      posted = JSON.parse(String(init?.body || '{}'));
      return jsonResponse({
        uuid: '11111111-2222-3333-4444-555555555555',
        next: { always: 'https://xumm.app/sign/11111111-2222-3333-4444-555555555555' },
      });
    });
    await createXamanPayload({
      key: 'k',
      secret: 's',
      txjson: { TransactionType: 'SetRegularKey' },
    });
    assert.equal(posted.options.return_url, undefined);
  });
});
