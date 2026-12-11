export async function endScoringSession(client, fetchImpl = fetch) {
  const { data: { session }, error } = await client.auth.getSession();
  if (error) throw error;
  if (session) {
    const { data: rows, error: queryError } = await client.from('match_sessions')
      .select('id,umpire_id,player_names').eq('umpire_id', session.user.id).eq('status', 'in_progress');
    if (queryError) throw queryError;
    const assigned = (rows || []).filter(row => {
      const umpire = row.player_names && 'umpireId' in row.player_names ? row.player_names.umpireId : row.umpire_id;
      return umpire === session.user.id;
    });
    if (assigned.some(row => row.player_names?.lobbyLocked)) {
      throw new Error('Finish or abandon your active match before ending this session.');
    }
    for (const row of assigned) {
      const response = await fetchImpl('/api/match/lobby', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${session.access_token}` },
        body: JSON.stringify({ action: 'leave_umpire', sessionId: row.id }),
      });
      if (!response.ok) {
        const body = await response.json();
        throw new Error(body.error || 'Unable to release your court. Please retry.');
      }
    }
  }
  const { error: signOutError } = await client.auth.signOut({ scope: 'local' });
  if (signOutError) throw signOutError;
}
