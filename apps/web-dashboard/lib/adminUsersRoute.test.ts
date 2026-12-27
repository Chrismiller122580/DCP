import { describe, it, before, beforeEach } from 'node:test';
import assert from 'node:assert/strict';

const ADMIN_KEY = 'test-admin-api-key-value';

describe('GET /api/v1/admin/users', () => {
  let usersGet: (request: Request) => Promise<Response>;

  before(async () => {
    process.env.DATABASE_URL = process.env.DATABASE_URL || 'postgresql://postgres:postgres@localhost:5432/dcp?schema=public';
    usersGet = (await import('../app/api/v1/admin/users/route')).GET;
  });

  beforeEach(() => {
    process.env.ADMIN_API_KEY = ADMIN_KEY;
  });

  it('requires admin auth', async () => {
    const res = await usersGet(new Request('http://localhost/api/v1/admin/users'));
    assert.equal(res.status, 401);
  });

  it('never returns passwordHash when the database is unavailable', async () => {
    const res = await usersGet(new Request('http://localhost/api/v1/admin/users', {
      headers: { 'x-admin-key': ADMIN_KEY },
    }));
    const body = await res.json();
    assert.equal(JSON.stringify(body).includes('passwordHash'), false);
  });
});
