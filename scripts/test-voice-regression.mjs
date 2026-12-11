import test from 'node:test';
import assert from 'node:assert/strict';
import { evaluateVoiceTranscript } from '../lib/voiceParser.js';
const command = (text,game={},extra={}) => evaluateVoiceTranscript({transcript:text,confidence:1,micMode:'headset',game,now:10000,...extra});
test('voice points are blocked while paused but explicit resume still works',()=>{
 assert.equal(command('point',{timerStatus:'paused'}).outcome,'rejected_paused');
 assert.equal(command('resume timer',{timerStatus:'paused'}).outcome,'accepted');
});
test('dialogs block voice controls and scoring',()=>{
 for(const text of ['point','fault','undo score','resume timer']) assert.equal(command(text,{interactionLocked:true,timerStatus:'paused',canUndo:true}).outcome,'rejected_state');
});
test('armed voice follow-up cannot score after pausing',()=>{
 assert.equal(command('serve in',{timerStatus:'paused'},{armed:{trigger:'point',armedAt:9999},micMode:'open_mic'}).outcome,'rejected_paused');
});
test('voice still protects viewers and completed games',()=>{
 assert.equal(command('point',{isGuest:true}).outcome,'rejected_state');
 assert.equal(command('point',{gameOver:true}).outcome,'rejected_state');
 assert.equal(command('no point').outcome,'ignored_unmatched');
});
