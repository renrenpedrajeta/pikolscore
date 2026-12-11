export const PROTOCOL_VERSION = 1;
export const RULES_VERSION = 'pikolscore.sideout.v1';
export const CONNECTION_STATES = ['unpaired', 'pending', 'approved', 'rejected', 'revoked', 'released', 'session_closed'];
export const MATCH_STATES = ['assigned', 'live', 'result_pending', 'review_required', 'completed'];
export const TERMINAL_CONNECTIONS = ['rejected', 'revoked', 'released', 'session_closed'];
const id = value => typeof value === 'string' && /^[A-Za-z0-9_-]{1,128}$/.test(value);
const label = value => typeof value === 'string' && value.trim().length > 0 && value.length <= 200;
export function requireContract(condition, message) {
  if (!condition) throw new Error(`Wrenque contract: ${message}`);
}
export function parseInvitation(raw) {
  let value;
  try { value = JSON.parse(raw); } catch { throw new Error('Scan a Wrenque court invitation QR, or enter the invite code shown by your organizer.'); }
  requireContract(value?.type === 'wrenque.court-invitation' && value.version === 1, 'unsupported invitation.');
  requireContract(typeof value.invitationToken === 'string' && /^[A-Za-z0-9_-]{32,512}$/.test(value.invitationToken), 'invalid invitation token.');
  return value.invitationToken;
}
export function normalizeInviteCode(value) {
  const code=typeof value==='string'?value.replace(/[\s-]/g,'').toUpperCase():'';
  if(!/^[A-HJ-NP-Z2-9]{8}$/.test(code)) throw new Error('Enter the 8-character invite code shown in Wrenque, for example ABCD-2345.');
  return code;
}
export function invitationSelector(body) {
  const hasToken=body.invitationToken!==undefined;
  const hasCode=body.inviteCode!==undefined;
  if(hasToken===hasCode) throw new Error('Provide either a QR invitation token or an invite code.');
  if(hasCode) return {inviteCode:normalizeInviteCode(body.inviteCode)};
  if(typeof body.invitationToken!=='string' || !/^[A-Za-z0-9_-]{32,512}$/.test(body.invitationToken)) throw new Error('Invalid QR invitation token.');
  return {invitationToken:body.invitationToken};
}
export function validateContext(context) {
  for (const field of ['organization', 'session', 'court']) requireContract(id(context?.[field]?.id) && label(context[field].name), `missing ${field} identity/name.`);
  return context;
}
export function validateRules(rules) {
  requireContract(rules?.rulesVersion === RULES_VERSION && rules.scoringType === 'side-out', 'unsupported scoring rules.');
  requireContract(['singles','doubles'].includes(rules.format), 'unsupported format.');
  requireContract(Number.isInteger(rules.targetScore) && rules.targetScore >= 1 && rules.targetScore <= 99 && rules.winBy === 2, 'unsupported target or win margin.');
  requireContract(rules.initialServingTeam === 0 || rules.initialServingTeam === 1, 'initial serving team is required.');
  requireContract(!rules.scoreCap && (!rules.bestOf || rules.bestOf === 1), 'score caps and multi-game matches are not supported in v1.');
}
export function validateConnection(value) {
  requireContract(value?.protocolVersion === 1 && CONNECTION_STATES.includes(value.status), 'unsupported connection response.');
  requireContract(Number.isSafeInteger(value.connectionVersion) && value.connectionVersion >= 0, 'connectionVersion is required.');
  requireContract(Number.isFinite(Date.parse(value.serverTime)), 'serverTime is required.');
  if (value.status === 'pending' || value.status === 'approved') validateContext(value.context);
  if (value.status === 'approved') {
    requireContract(id(value.assignment?.id) && Number.isSafeInteger(value.assignment.generation) && label(value.assignment.umpireName), 'assignment is incomplete.');
  }
  if (value.match) {
    requireContract(value.status === 'approved', 'match disclosed without approval.');
    const m=value.match;
    requireContract(id(m.id) && Number.isSafeInteger(m.version) && m.version >= 0 && MATCH_STATES.includes(m.status), 'invalid match identity/state.');
    validateRules(m.rules);
    requireContract(Array.isArray(m.teams) && m.teams.length === 2, 'two teams are required.');
    m.teams.forEach(team => {
      requireContract(id(team.id) && label(team.name) && Array.isArray(team.players) && team.players.length === (m.rules.format === 'singles' ? 1 : 2), 'invalid team roster.');
      team.players.forEach(player => requireContract(id(player.id) && label(player.name), 'invalid player.'));
    });
    const e=m.engine;
    requireContract(e && Array.isArray(e.scores) && e.scores.length === 2 && e.scores.every(n=>Number.isSafeInteger(n)&&n>=0), 'invalid score state.');
    requireContract([0,1].includes(e.servingTeam) && [1,2].includes(e.serverNumber) && ['left','right'].includes(e.serverCourt), 'invalid service state.');
    requireContract(e.format===m.rules.format && e.targetScore===m.rules.targetScore && e.winBy===m.rules.winBy, 'engine rules do not match the assigned rules.');
    requireContract(typeof e.gameOver==='boolean' && [null,0,1].includes(e.winner) && Array.isArray(e.log), 'invalid completion/history state.');
    requireContract(Array.isArray(e.courtPositions) && e.courtPositions.length===2 && e.courtPositions.every(p=>p && typeof p.left==='string' && typeof p.right==='string'), 'invalid player positions.');
    requireContract(e.log.every(entry=>entry && typeof entry==='object' && typeof (entry.message || entry.m)==='string'), 'invalid match log.');
    requireContract(m.rules.format!=='singles' || e.serverNumber===1, 'invalid singles server.');
    requireContract(!['result_pending','review_required','completed'].includes(m.status) || (e.gameOver && [0,1].includes(e.winner)), 'result requires a finished game.');
    requireContract(typeof m.canUndo==='boolean', 'canUndo is required.');
    requireContract(m.clock && ['idle','running','paused'].includes(m.clock.status) && Number.isFinite(m.clock.accumulatedMs) && m.clock.accumulatedMs>=0, 'invalid timer.');
    requireContract(m.clock.status!=='running' || Number.isFinite(m.clock.startedAt), 'running timer requires epoch milliseconds.');
  }
  return value;
}
export function actionEnvelope(connection, type, team, actionId) {
  requireContract(connection?.status === 'approved' && connection.match, 'no authorized match.');
  requireContract(id(actionId), 'invalid action ID.');
  const action={ type };
  if (type==='RALLY_WON') { requireContract([0,1].includes(team), 'invalid rally team.'); action.team=team; }
  requireContract(['START','RALLY_WON','UNDO','PAUSE','RESUME','SUBMIT_RESULT'].includes(type), 'unsupported action.');
  return { protocolVersion:1, actionId, assignmentId:connection.assignment.id, assignmentGeneration:connection.assignment.generation,
    matchId:connection.match.id, expectedMatchVersion:connection.match.version, action };
}
export function acceptConnection(previous, incoming) {
  validateConnection(incoming);
  // A newly issued bridge cookie is a different authorization stream. Never keep
  // an old approved assignment when the new device credential is unpaired.
  if (previous?.deviceSessionExpiresAt && incoming.deviceSessionExpiresAt && previous.deviceSessionExpiresAt!==incoming.deviceSessionExpiresAt) {
    return incoming.deviceSessionExpiresAt>previous.deviceSessionExpiresAt?incoming:previous;
  }
  if (previous && incoming.connectionVersion < previous.connectionVersion) return previous;
  return incoming;
}
