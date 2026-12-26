import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  joinPathForCode,
  joinPathPreservingReferral,
  normalizeJoinCode,
  referralFromJoinLocation,
} from './joinInvite';

describe('join invite paths', () => {
  it('normalizes referral codes and rejects junk', () => {
    assert.equal(normalizeJoinCode(' ab12cd '), 'AB12CD');
    assert.equal(normalizeJoinCode('trade-1'), 'TRADE1');
    assert.equal(normalizeJoinCode('no'), '');
    assert.equal(normalizeJoinCode('javascript:alert(1)'), '');
  });

  it('builds /join and /join/[code] without 404ing a bare invite', () => {
    assert.equal(joinPathForCode(''), '/join');
    assert.equal(joinPathForCode('trade1'), '/join/TRADE1');
  });

  it('preserves the referral code from the path or query', () => {
    assert.equal(referralFromJoinLocation({ pathname: '/join/trade1' }), 'TRADE1');
    assert.equal(referralFromJoinLocation({ pathname: '/join', search: '?ref=trade1' }), 'TRADE1');
    assert.equal(referralFromJoinLocation({ pathname: '/join', search: 'code=admin1' }), 'ADMIN1');
    assert.equal(referralFromJoinLocation({ pathname: '/join/TRADE1', codeParam: 'trade1' }), 'TRADE1');
    assert.equal(joinPathPreservingReferral({ pathname: '/join', search: '?ref=trade1' }), '/join/TRADE1');
    assert.equal(joinPathPreservingReferral({ pathname: '/join' }), '/join');
  });
});
