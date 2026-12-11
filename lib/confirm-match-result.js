import { buildMatchResultPayload, dispatchMatchWebhook } from './match-results.js';

export class ResultError extends Error {
  constructor(message, status = 500) { super(message); this.status = status; }
}

// All writes use the version read above: concurrent scoring/confirmation must retry.
export async function confirmMatchResult({ client, userId, sessionId, clientSnapshot = {}, dispatch = dispatchMatchWebhook, now = () => new Date().toISOString() }) {
  if (!client) throw new ResultError('Cloud storage is unavailable.', 503);
  if (!sessionId) throw new ResultError('A match session is required.', 400);
  const { data: session, error } = await client.from('match_sessions').select('*').eq('id', sessionId).maybeSingle();
  if (error) throw new ResultError('Unable to read the match. Please retry.');
  if (!session) throw new ResultError('Match session not found.', 404);
  const assigned = session.player_names && 'umpireId' in session.player_names ? session.player_names.umpireId : session.umpire_id;
  if (!assigned || assigned !== userId) throw new ResultError('Only the officiating umpire can confirm this match.', 403);
  if (session.status === 'abandoned') throw new ResultError('An abandoned match cannot be confirmed.', 409);
  let saved = session;
  const stamp = now();
  if (!session.player_names?.confirmedResult) {
    const { data: events, error: eventsError } = await client.from('match_events').select('*').eq('session_id', sessionId).eq('status', 'active').order('sequence', { ascending: true });
    if (eventsError) throw new ResultError('Unable to read match history. Please retry.');
    const result = buildMatchResultPayload({ session, events: events || [], clientSnapshot: { ...clientSnapshot, sessionId, umpireId: assigned }, confirmedAt: stamp });
    const { data, error: saveError } = await client.from('match_sessions').update({
      status: 'completed', score_team0: result.finalScore.team0, score_team1: result.finalScore.team1,
      winner_team: result.winner?.teamIndex ?? null, completed_at: session.completed_at || stamp,
      timer_status: session.timer_status === 'running' ? 'paused' : session.timer_status,
      player_names: { ...session.player_names, confirmedResult: result, confirmedAt: stamp, pairedTvIds: [], tvClosedReason: 'completed', tvClosedAt: stamp },
      version: session.version + 1, updated_at: stamp,
    }).eq('id', sessionId).eq('version', session.version).eq('status', session.status).select('*').maybeSingle();
    if (saveError) throw new ResultError('Unable to save the result. Your match is still available; please retry.');
    if (!data) throw new ResultError('The match changed while saving. Please retry.', 409);
    saved = data;
  }
  const result = saved.player_names.confirmedResult;
  const previous = saved.player_names.webhookDelivery;
  if (previous?.delivered || previous?.configured === false) return { success: true, result, webhook: previous };
  if (previous?.processing && Date.parse(previous.startedAt) + 60000 > Date.parse(stamp)) {
    return { success: true, result, webhook: { configured: true, delivered: false, processing: true } };
  }
  // Claim delivery so simultaneous confirmations cannot both send it. Expired claims can retry.
  const { data: claimed, error: claimError } = await client.from('match_sessions').update({
    player_names: { ...saved.player_names, webhookDelivery: { processing: true, startedAt: stamp } },
    version: saved.version + 1,
  }).eq('id', sessionId).eq('version', saved.version).select('*').maybeSingle();
  if (claimError || !claimed) return { success: true, result, webhook: { configured: true, delivered: false, error: 'Delivery could not be started. Please retry.' } };
  let webhook;
  try { webhook = await dispatch(result); }
  catch { webhook = { configured: true, delivered: false, error: 'Delivery failed. Please retry.' }; }
  const { data: recorded, error: deliveryError } = await client.from('match_sessions').update({
    player_names: { ...claimed.player_names, webhookDelivery: webhook }, version: claimed.version + 1,
  }).eq('id', sessionId).eq('version', claimed.version).select('id').maybeSingle();
  if (deliveryError || !recorded) webhook = { configured: true, delivered: false, error: 'Delivery status could not be saved. Wait a minute and retry.' };
  return { success: true, result, webhook };
}
