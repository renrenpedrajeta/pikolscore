// Portable reference reducer for Wrenque's transactional action processor.
// Authorization, locking, action deduplication and persistence belong to Wrenque.
import { PickleballEngine } from '../engine.js';
import { changeClock, elapsedMilliseconds } from '../elapsed-clock.js';
import { validateRules } from './protocol.js';
export function createAssignedMatch({id,teams,rules}) {
  validateRules(rules);
  const engine=new PickleballEngine({format:rules.format,targetScore:rules.targetScore,winBy:rules.winBy,servingTeam:rules.initialServingTeam,teamNames:teams.map(t=>t.name),playerNames:{team0:teams[0].players.map(p=>p.name),team1:teams[1].players.map(p=>p.name)}});
  return {id,version:0,status:'assigned',teams:structuredClone(teams),rules:structuredClone(rules),engine:JSON.parse(engine.saveSnapshot()),clock:changeClock({},'reset'),canUndo:false,history:[]};
}
export function applyScoringAction(previous,command,now=Date.now()) {
  if(command.matchId!==previous.id || command.expectedMatchVersion!==previous.version) throw new Error('STALE_MATCH');
  const next=structuredClone(previous);const type=command.action.type;
  const engine=new PickleballEngine();engine.restoreSnapshot(JSON.stringify(previous.engine));engine.history=[...(previous.history || [])];
  if(type==='START') {
    if(next.status!=='assigned')throw new Error('INVALID_STATE');
    next.status='live';next.clock=changeClock(next.clock,'resume',now);
  } else {
    if(next.status!=='live')throw new Error('MATCH_LOCKED');
    if(type==='RALLY_WON') {
      if(engine.gameOver || next.clock.status!=='running')throw new Error('SCORING_LOCKED');
      engine.rallyWon(command.action.team,Math.floor(elapsedMilliseconds(next.clock,now)/1000));
      if(engine.gameOver)next.clock=changeClock(next.clock,'pause',now);
    } else if(type==='UNDO') {
      const wasOver=engine.gameOver;
      if(!engine.undo())throw new Error('NOTHING_TO_UNDO');
      if(wasOver)next.clock=changeClock(next.clock,'pause',now);
    } else if(type==='PAUSE' || type==='RESUME') {
      if(engine.gameOver)throw new Error('SCORING_LOCKED');
      next.clock=changeClock(next.clock,type==='PAUSE'?'pause':'resume',now);
    } else if(type==='SUBMIT_RESULT') {
      if(!engine.gameOver || ![0,1].includes(engine.winner))throw new Error('RESULT_NOT_READY');
      next.status='result_pending';next.clock=changeClock(next.clock,'pause',now);
      next.result={scores:[...engine.scores],winner:engine.winner,submittedAt:new Date(now).toISOString()};
    } else throw new Error('UNSUPPORTED_ACTION');
  }
  next.engine=JSON.parse(engine.saveSnapshot());next.history=[...engine.history];next.canUndo=next.status==='live'&&next.history.length>0;next.version++;
  return next;
}
export function publicMatch(match) {const {history,...rest}=match;return rest;}
