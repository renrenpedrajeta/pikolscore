export function normalizeScorerName(value) {
  const name = typeof value === 'string' ? value.trim().replace(/\s+/g, ' ') : '';
  if (!name || name.length > 80 || /[\u0000-\u001f\u007f]/.test(name)) {
    throw new Error('Enter your name using 1–80 characters.');
  }
  return name;
}

export async function startScoringSession(client, value) {
  const name = normalizeScorerName(value);
  const { data: existing, error: sessionError } = await client.auth.getSession();
  if (sessionError) throw sessionError;
  let session = existing.session;
  if (!session) {
    const { data, error } = await client.auth.signInAnonymously({
      options: { data: { full_name: name, role: 'referee' } },
    });
    if (error) throw error;
    session = data.session;
  }
  if (!session?.user) throw new Error('Unable to start your scoring session. Please retry.');
  const { data: profile, error: profileError } = await client
    .from('profiles').select('id,role,full_name').eq('id', session.user.id).single();
  if (profileError) throw profileError;
  if (profile.role !== 'referee') throw new Error('This browser has a player session. End that session before starting scoring.');
  // Never look up an identity by name or overwrite an existing scorer's identity.
  return session;
}
