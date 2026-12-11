import assert from 'node:assert/strict';
import { test } from 'node:test';
import { normalizeScorerName, startScoringSession } from '../lib/scoring-entry.js';
import { endScoringSession } from '../lib/end-scoring-session.js';

test('names are trimmed, bounded and reject blank/control characters', () => {
  assert.equal(normalizeScorerName('  Gwen   Cruz  '), 'Gwen Cruz');
  for (const value of ['', '   ', 'x'.repeat(81), 'Gwen\u0000', null]) {
    assert.throws(() => normalizeScorerName(value));
  }
});

function entryClient(session = null, role = 'referee') {
  let creations = 0;
  return {
    get creations() { return creations; },
    auth: {
      getSession: async () => ({ data: { session } }),
      signInAnonymously: async () => {
        creations++;
        session = { user: { id: crypto.randomUUID() } };
        return { data: { session } };
      },
    },
    from: () => ({ select: () => ({ eq: () => ({ single: async () => ({ data: { role } }) }) }) }),
  };
}
test('same names in independent browsers do not share an identity', async () => {
  const first = await startScoringSession(entryClient(), 'Gwen');
  const second = await startScoringSession(entryClient(), 'Gwen');
  assert.notEqual(first.user.id, second.user.id);
});
test('existing sessions are reused, never located or replaced by name', async () => {
  const session = { user: { id: 'existing' } };
  const client = entryClient(session);
  assert.equal(await startScoringSession(client, 'New name'), session);
  assert.equal(client.creations, 0);
  await assert.rejects(startScoringSession(entryClient(session, 'player'), 'Gwen'), /player session/);
});
function exitClient(locked) {
  let signedOut = false;
  return {
    get signedOut() { return signedOut; },
    auth: {
      getSession: async () => ({ data: { session: { user: { id: 'me' }, access_token: 'test-token' } } }),
      signOut: async () => { signedOut = true; return {}; },
    },
    from: () => ({ select: () => ({ eq: () => ({ eq: async () => ({ data: [
      { id: 'mine', umpire_id: 'me', player_names: { umpireId: 'me', lobbyLocked: locked } },
      { id: 'released', umpire_id: 'me', player_names: { umpireId: null } },
    ] }) }) }) }),
  };
}
test('live matches prevent session termination', async () => {
  const client = exitClient(true);
  await assert.rejects(endScoringSession(client, () => assert.fail('Must not release live match')), /Finish or abandon/);
  assert.equal(client.signedOut, false);
});
test('only currently assigned idle courts are released before sign-out', async () => {
  const client = exitClient(false);
  const released = [];
  await endScoringSession(client, async (_url, request) => {
    assert.equal(client.signedOut, false);
    released.push(JSON.parse(request.body).sessionId);
    return { ok: true };
  });
  assert.deepEqual(released, ['mine']);
  assert.equal(client.signedOut, true);
});
test('release failure keeps the session available for retry', async () => {
  const client = exitClient(false);
  await assert.rejects(endScoringSession(client, async () => ({ ok: false, json: async () => ({ error: 'Court busy' }) })), /Court busy/);
  assert.equal(client.signedOut, false);
});
