import { engineToRallyState, sessionToEngine, headSessionToEngine } from '../lib/hydrate.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import { PickleballEngine } from '../lib/engine.js';
import { changeClock, elapsedMilliseconds, formatElapsed } from '../lib/elapsed-clock.js';

const make = options => new PickleballEngine({ teamNames: ['Team A', 'Team B'], ...options });
test('opening loss sides out at 0–0–2; preview is non-mutating', () => {
 const e=make(); const before=e.saveSnapshot(); const p=e.previewRally(1);
 assert.equal(e.getState().callCompact,'0–0–2'); assert.equal(e.saveSnapshot(),before);
 assert.equal(p.event,'sideOut'); e.rallyWon(1); assert.equal(e.getState().callCompact,'0–0–1'); assert.equal(e.servingTeam,1);
});
test('mockup states and both possible next rallies', () => {
 const e=make(); e.scores=[6,4]; e.serverNumber=2;
 e.rallyWon(1); assert.equal(e.getState().callCompact,'4–6–1'); assert.deepEqual(e.scores,[6,4]);
 const before=e.saveSnapshot(); e.rallyWon(1); assert.equal(e.getState().callCompact,'5–6–1');
 e.restoreSnapshot(before); e.rallyWon(0); assert.equal(e.getState().callCompact,'4–6–2');
});
test('points preserve server identity, swap only serving positions; service losses do not swap', () => {
 const e=make(); const initial=structuredClone(e.courtPositions); const player=e.courtPositions[0].right;
 e.rallyWon(0); assert.equal(e.courtPositions[0][e.serverCourt],player); assert.deepEqual(e.courtPositions[1],initial[1]);
 const positions=structuredClone(e.courtPositions); e.rallyWon(1); assert.deepEqual(e.courtPositions,positions); assert.equal(e.serverCourt,'right');
 e.rallyWon(0); assert.deepEqual(e.courtPositions,positions); assert.equal(e.serverNumber,2);
});
test('win by two and undo/redo game completion', () => {
 const e=make(); e.scores=[10,10]; e.rallyWon(0); assert.equal(e.gameOver,false); e.rallyWon(0); assert.equal(e.gameOver,true);
 e.undo(); assert.equal(e.gameOver,false); assert.deepEqual(e.scores,[11,10]); e.redo(); assert.equal(e.gameOver,true);
 const other=make(); other.scores=[10,9]; other.rallyWon(0); assert.equal(other.gameOver,true);
});
test('undo restores every service transition and player position', () => {
 const e=make(); const snapshots=[];
 for(const winner of [0,1,0,0,1]) { snapshots.push(e.saveSnapshot()); e.rallyWon(winner); }
 while(snapshots.length){ e.undo(); assert.equal(e.saveSnapshot(),snapshots.pop()); }
 assert.equal(e.getState().canUndo,false);
});
test('single service turns and score calls remain separate from doubles', () => {
 const e=make({format:'singles'}); e.rallyWon(1); assert.equal(e.servingTeam,1); assert.equal(e.getState().callCompact,'0–0');
 e.rallyWon(1); assert.equal(e.serverCourt,'left'); assert.equal(e.getState().callCompact,'1–0');
});
test('configured rules survive refresh and old snapshots retain defaults', () => {
 const e=make({targetScore:15,winBy:3}); e.scores=[14,13]; const restored=make(); restored.restoreSnapshot(e.saveSnapshot());
 assert.equal(restored.targetScore,15); assert.equal(restored.winBy,3); restored.rallyWon(0); assert.equal(restored.gameOver,false);
 restored.rallyWon(0); assert.equal(restored.gameOver,true);
 const old=JSON.parse(e.saveSnapshot()); delete old.targetScore; delete old.winBy; const legacy=make(); legacy.restoreSnapshot(JSON.stringify(old)); assert.equal(legacy.targetScore,11);
});
test('previews equal applied transitions across varied states', () => {
 const e=make(); for (let i=0;i<100;i++) { const winner=(i*7%11)<5?0:1; const p=e.previewRally(winner); const result=e.rallyWon(winner); assert.equal(result.event,p.event); assert.deepEqual(e.scores,p.state.scores); assert.equal(e.servingTeam,p.state.servingTeam); assert.equal(e.serverNumber,p.state.serverNumber); if(e.gameOver)e.reset(); }
});
test('elapsed clock resumes accumulated time and survives serialization/background gaps', () => {
 let c=changeClock({},'reset',0); c=changeClock(c,'start',1000); assert.equal(elapsedMilliseconds(c,6000),5000);
 c=changeClock(c,'pause',6500); assert.equal(elapsedMilliseconds(c,20000),5500);
 c=changeClock(c,'start',20000); c=JSON.parse(JSON.stringify(c)); assert.equal(elapsedMilliseconds(c,30000),15500);
 c=changeClock(c,'pause',30000); assert.equal(elapsedMilliseconds(c,40000),15500);
 assert.equal(formatElapsed(65),'01:05'); assert.equal(formatElapsed(3661),'01:01:01');
});

test('default team labels migrate without replacing custom names', () => {
 const e=new PickleballEngine(); assert.deepEqual(e.teamNames,['Team A','Team B']);
 const saved=JSON.parse(e.saveSnapshot()); saved.teamNames=['Team Omega','Custom club']; e.restoreSnapshot(JSON.stringify(saved));
 assert.deepEqual(e.teamNames,['Team A','Custom club']);
});

test('cloud ledger hydration restores active scores, settings, undo and display state', () => {
 const e=make({targetScore:15}); const initial=engineToRallyState(e); e.rallyWon(0); const first=engineToRallyState(e); e.rallyWon(1); const last=engineToRallyState(e);
 const session={format:'doubles',initial_state:initial,team_names:e.teamNames,player_names:e.playerNames};
 const restored=make(); sessionToEngine(restored,session,[{status:'active',sequence:1,state_after:first},{status:'active',sequence:2,state_after:last}]);
 assert.deepEqual(restored.scores,[1,0]); assert.equal(restored.servingTeam,1); assert.equal(restored.targetScore,15);
 restored.undo(); assert.equal(restored.servingTeam,0); assert.equal(restored.serverNumber,2);
 const display=make(); headSessionToEngine(display,{...session,score_team0:1,score_team1:0,serving_team:1,server_number:1,status:'in_progress'});
 assert.equal(display.getState().callCompact,'0–1–1');
});

test('side-out score-call cue survives refresh and undo, and clears on the next rally', () => {
 const e=make(); assert.equal(e.getState().lastRallyWasSideOut,false);
 e.rallyWon(1); assert.equal(e.getState().lastRallyWasSideOut,true);
 const restored=make(); restored.restoreSnapshot(e.saveSnapshot()); assert.equal(restored.getState().lastRallyWasSideOut,true);
 e.rallyWon(1); assert.equal(e.getState().lastRallyWasSideOut,false);
 e.undo(); assert.equal(e.getState().lastRallyWasSideOut,true);
 e.undo(); assert.equal(e.getState().lastRallyWasSideOut,false);
 const legacy=JSON.parse(restored.saveSnapshot()); delete legacy.log[0].event;
 restored.restoreSnapshot(JSON.stringify(legacy)); assert.equal(restored.getState().lastRallyWasSideOut,true);
 const server1=make(); server1.serverNumber=1; server1.rallyWon(1); assert.equal(server1.getState().lastRallyWasSideOut,false);
});

test('editable target persists across refresh and rally undo/redo', () => {
 const e=make(); assert.equal(e.targetScore,11); e.rallyWon(0); e.setTargetScore(15);
 e.undo(); assert.equal(e.targetScore,15); e.redo(); assert.equal(e.targetScore,15);
 const restored=make(); restored.restoreSnapshot(e.saveSnapshot()); assert.equal(restored.targetScore,15);
 restored.scores=[14,13]; restored.rallyWon(0); assert.equal(restored.gameOver,true);
});
test('target validation prevents invalid or retroactive wins', () => {
 const e=make(); for(const value of ['',0,-1,100,1.5,'abc']) assert.throws(()=>e.setTargetScore(value));
 e.scores=[8,4]; assert.throws(()=>e.setTargetScore(8)); assert.throws(()=>e.setTargetScore(7));
 e.setTargetScore(9); e.rallyWon(0); assert.equal(e.gameOver,true); assert.throws(()=>e.setTargetScore(15));
});
test('high target games can continue beyond 99 to satisfy the winning margin', () => {
 const e=make(); e.setTargetScore(99); e.scores=[98,98]; e.rallyWon(0); assert.equal(e.gameOver,false);
 e.rallyWon(0); assert.equal(e.gameOver,true); assert.equal(e.scores[0],100);
});

test('team settings survive rally undo and redo', () => {
 const e=make(); e.rallyWon(0); e.rallyWon(1); e.undo();
 e.setTeamName(0,'Gwen & Ren'); e.setTeamName(1,'Leslie & Jo');
 e.redo(); assert.deepEqual(e.teamNames,['Gwen & Ren','Leslie & Jo']);
 e.undo(); e.undo(); assert.deepEqual(e.teamNames,['Gwen & Ren','Leslie & Jo']);
});

test('starting team survives refresh and determines opening scoring and side out', () => {
 const e=make(); assert.equal(e.servingTeam,0);
 assert.equal(e.setStartingTeam(1),true); assert.equal(e.getState().callCompact,'0–0–2');
 const restored=make(); restored.restoreSnapshot(e.saveSnapshot());
 assert.equal(restored.servingTeam,1); restored.rallyWon(1); assert.deepEqual(restored.scores,[0,1]);
 restored.rallyWon(0); assert.equal(restored.servingTeam,0); assert.equal(restored.serverNumber,1);
 e.rallyWon(0); assert.deepEqual(e.scores,[0,0]); assert.equal(e.servingTeam,0); assert.equal(e.serverNumber,1);
});

test('starting team locks during play and after undo, and new games default to Team A', () => {
 const e=make();
 for (const status of ['running','paused']) assert.equal(e.setStartingTeam(1,status),false);
 assert.equal(e.setStartingTeam(9),false); e.setStartingTeam(1); e.rallyWon(1);
 assert.equal(e.setStartingTeam(0),false); e.undo(); assert.equal(e.setStartingTeam(0),false);
 e.reset(); assert.equal(e.servingTeam,0); assert.equal(e.setStartingTeam(1),true);
 const singles=make({format:'singles'}); singles.setStartingTeam(1);
 assert.equal(singles.serverNumber,1); assert.equal(singles.getState().callCompact,'0–0');
});
