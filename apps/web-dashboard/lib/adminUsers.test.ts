import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { payloadHasPasswordHash, publicAdminUser, publicAdminUsers } from './adminUsers';

describe('publicAdminUser', () => {
  it('strips passwordHash and other secret fields', () => {
    const cleaned = publicAdminUser({
      id: 'u1',
      email: 'admin@example.com',
      passwordHash: 'abc123',
      role: 'admin',
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-02T00:00:00.000Z',
      preferences: { goalXrp: 100 },
    });
    assert.ok(cleaned);
    assert.equal(cleaned?.email, 'admin@example.com');
    assert.equal('passwordHash' in (cleaned as object), false);
    assert.equal(payloadHasPasswordHash(cleaned), false);
  });

  it('sanitizes a list of users', () => {
    const rows = publicAdminUsers([
      { id: 'u1', email: 'a@example.com', passwordHash: 'secret', role: 'admin', createdAt: '', updatedAt: '', preferences: null },
    ]);
    assert.equal(rows.length, 1);
    assert.equal(payloadHasPasswordHash(rows), false);
  });
});
