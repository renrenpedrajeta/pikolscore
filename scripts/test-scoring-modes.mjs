import test from 'node:test';
import assert from 'node:assert/strict';
import { resolveAuthenticatedDestination } from '../lib/auth-session.js';

test('name-only entry opens mode selection without reading court sessions', async () => {
  const client = { from(table) {
    assert.equal(table, 'profiles');
    return { select() { return this; }, eq() { return this; }, async maybeSingle() { return { data: { role: 'referee' } }; } };
  } };
  assert.equal(await resolveAuthenticatedDestination(client, 'scorer', {}), '/modes');
});

test('signed-out entry still requires a name session', async () => {
  assert.equal(await resolveAuthenticatedDestination(null, null), '/umpire');
});
