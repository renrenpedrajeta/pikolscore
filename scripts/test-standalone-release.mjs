import test from 'node:test';
import assert from 'node:assert/strict';
import { PickleballEngine } from '../lib/engine.js';
import { decodeSavedGame, readSavedGame, writeSavedGame } from '../lib/local-game-storage.js';
import { resolveAuthenticatedDestination } from '../lib/auth-session.js';
const store = () => { const values = new Map(); return { getItem:k=>values.get(k)??null, setItem:(k,v)=>values.set(k,v) }; };
const saved = engine => ({ snapshot: engine.saveSnapshot(), history: engine.history, redoStack: engine.redoStack });

test('retired court and TV destinations never query or assign courts', async () => {
 const client = {from(){throw new Error('Legacy database lookup');}};
 for (const target of [{court:1},{tv:'old-tv'},{session:'old-session'}]) assert.equal(await resolveAuthenticatedDestination(client,'qa',target),'/modes');
});

test('early ending preserves scores, has no winner or draw, restores and undoes', () => {
 for (const winners of [[],[0,0]]) {
  const engine = new PickleballEngine(); for(const team of winners) engine.rallyWon(team);
  const before = engine.saveSnapshot(); engine.endEarly(23);
  assert.equal(engine.getState().winner,null); assert.equal(engine.getState().isDraw,false);
  assert.equal(engine.getState().endedEarly,true); assert.equal(engine.endEarly(25),false);
  const restored = new PickleballEngine(); restored.restoreSnapshot(engine.saveSnapshot());
  assert.equal(restored.getState().endedEarly,true); assert.deepEqual(restored.scores,engine.scores);
  engine.undo(); assert.equal(engine.saveSnapshot(),before); engine.redo(); assert.equal(engine.endedEarly,true);
  engine.reset(); assert.equal(engine.endedEarly,false); assert.equal(engine.gameOver,false);
 }
});

test('saved score, rules, names and full undo history round trip', () => {
 const engine = new PickleballEngine({targetScore:15}); engine.setTeamName(0,'QA A'); engine.setStartingTeam(1); engine.rallyWon(1); engine.rallyWon(0); engine.undo();
 const data = decodeSavedGame(JSON.stringify(saved(engine)));
 const restored = new PickleballEngine(); restored.restoreSnapshot(data.snapshot); restored.history=data.history; restored.redoStack=data.redoStack;
 assert.deepEqual(restored.getState(),engine.getState()); restored.redo(); assert.equal(restored.servingTeam,0);
});

test('damaged current save recovers the prior valid state without modifying storage', () => {
 const storage=store(), engine=new PickleballEngine();
 writeSavedGame(storage,'game',saved(engine)); engine.rallyWon(0); writeSavedGame(storage,'game',saved(engine));
 storage.setItem('game','damaged'); const result=readSavedGame(storage,'game');
 assert.equal(result.recovered,true); assert.deepEqual(JSON.parse(result.snapshot).scores,[0,0]); assert.equal(storage.getItem('game'),'damaged');
});

test('unrecoverable and semantically invalid saves are reported, never silently reset', () => {
 const storage=store(); storage.setItem('game','damaged'); assert.throws(()=>readSavedGame(storage,'game')); assert.equal(storage.getItem('game'),'damaged');
 const data=JSON.parse(new PickleballEngine().saveSnapshot());
 for (const update of [{scores:[-1,0]},{servingTeam:4},{teamNames:[null,'B']},{targetScore:0},{log:'bad'}]) assert.throws(()=>decodeSavedGame(JSON.stringify({...data,...update})));
});

test('blocked or full storage reports failed saving while the in-memory game remains usable', () => {
 const engine=new PickleballEngine(); engine.rallyWon(0);
 assert.throws(()=>writeSavedGame({getItem:()=>null,setItem:()=>{throw new Error('Quota exceeded');}},'game',saved(engine)));
 assert.deepEqual(engine.scores,[1,0]); engine.rallyWon(0); assert.deepEqual(engine.scores,[2,0]);
 assert.throws(()=>readSavedGame({getItem:()=>{throw new Error('Storage blocked');}},'game'));
});
