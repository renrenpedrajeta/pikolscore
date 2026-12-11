import test from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { normalizeInviteCode,parseInvitation,validateConnection,actionEnvelope,acceptConnection } from '../lib/wrenque/protocol.js';
import { bridgeConfig,newDevice,sealDevice,openDevice,upstreamRequest,forwardWrenque } from '../lib/wrenque/server.js';
import { createAssignedMatch,applyScoringAction } from '../lib/wrenque/scoring.js';
import { createFixture,invitationToken,teams,rules } from './wrenque-fixture.mjs';
const qr=JSON.stringify({type:'wrenque.court-invitation',version:1,invitationToken});
const key=randomBytes(32);

test('QR accepts only the versioned invitation, not arbitrary URLs or court IDs',()=>{
 assert.equal(parseInvitation(qr),invitationToken);
 for(const value of ['https://evil.test',JSON.stringify({courtId:'1'}),JSON.stringify({type:'wrenque.court-invitation',version:2,invitationToken}),JSON.stringify({type:'wrenque.court-invitation',version:1,invitationToken:'short'})])assert.throws(()=>parseInvitation(value));
});
test('bridge fails closed without configuration and does not allow remote HTTP or injected paths',()=>{
 assert.throws(()=>bridgeConfig({}),{code:'INTEGRATION_NOT_CONFIGURED'});
 const env={WRENQUE_COOKIE_SECRET:key.toString('hex'),WRENQUE_API_BASE_URL:'http://evil.test',WRENQUE_ALLOW_LOCAL_HTTP:'true'};
 assert.throws(()=>bridgeConfig(env));
 assert.equal(bridgeConfig({...env,WRENQUE_API_BASE_URL:'http://127.0.0.1:4123'}).base,'http://127.0.0.1:4123');
 assert.throws(()=>upstreamRequest('action',{matchId:'../../admin'}));assert.throws(()=>upstreamRequest('admin'));
});
test('device credential is authenticated, encrypted, and expires',()=>{
 const device=newDevice(1000),sealed=sealDevice(device,key);
 assert.equal(sealed.includes(device.token),false);assert.deepEqual(openDevice(sealed,key,2000),device);
 assert.equal(openDevice(sealed,randomBytes(32),2000),null);assert.equal(openDevice(sealed,key,device.expiresAt),null);
 assert.equal(openDevice(sealed.slice(0,-8)+'ABCDEFGH',key,2000),null);
});
test('side-out reducer starts only on accepted START, supports pause/undo, and does not award receiving points',()=>{
 let match=createAssignedMatch({id:'m1',teams,rules});
 const act=(type,team)=>{match=applyScoringAction(match,{matchId:match.id,expectedMatchVersion:match.version,action:{type,team}},1000);};
 assert.throws(()=>act('RALLY_WON',0),/MATCH_LOCKED/);assert.equal(match.clock.status,'idle');
 act('START');assert.equal(match.clock.startedAt,1000);assert.throws(()=>act('START'),/INVALID_STATE/);
 act('RALLY_WON',1);assert.deepEqual(match.engine.scores,[0,0]);assert.equal(match.engine.servingTeam,1);assert.equal(match.engine.serverNumber,1);
 act('UNDO');assert.equal(match.engine.servingTeam,0);act('PAUSE');assert.throws(()=>act('RALLY_WON',0),/SCORING_LOCKED/);act('RESUME');act('RALLY_WON',0);assert.deepEqual(match.engine.scores,[1,0]);
});
test('unsupported rules are rejected rather than silently changed',()=>{
 for(const patch of [{rulesVersion:'other'},{scoringType:'rally'},{scoreCap:15},{bestOf:3},{targetScore:0},{winBy:1}])assert.throws(()=>createAssignedMatch({id:'m',teams,rules:{...rules,...patch}}));
});
test('pairing, approval, result confirmation and organizer-assigned next match follow the contract',async()=>{
 const fixture=createFixture(),token='test-device';
 const get=()=>fixture.execute('/api/pikol/connection','GET',token);
 const send=async(type,team,actionId)=>{const c=await get();const body=actionEnvelope(c,type,team,actionId);return fixture.execute(`/api/pikol/matches/${c.match.id}/${type==='START'?'start':type==='SUBMIT_RESULT'?'result':'actions'}`,'POST',token,body);};
 assert.equal((await get()).status,'unpaired');
 const requested=await fixture.execute('/api/pikol/requests','POST',token,{invitationToken,requestId:'req-1',umpireDisplayName:'Gwen'});validateConnection(requested);assert.equal(requested.status,'pending');
 await assert.rejects(fixture.execute('/api/pikol/matches/m1/actions','POST',token,{}),{status:403});
 fixture.organizer('approve');assert.equal((await get()).match,null);fixture.organizer('assign');validateConnection(await get());
 const initial=await get();await send('START',undefined,'start-1');
 const afterStart=await get();const rally=actionEnvelope(afterStart,'RALLY_WON',0,'rally-1');
 const path=`/api/pikol/matches/${afterStart.match.id}/actions`;
 const once=await fixture.execute(path,'POST',token,rally);const twice=await fixture.execute(path,'POST',token,rally);assert.deepEqual(once.match,twice.match);
 await assert.rejects(fixture.execute(path,'POST',token,{...rally,action:{type:'RALLY_WON',team:1}}),{code:'ACTION_ID_REUSED'});
 await assert.rejects(fixture.execute(path,'POST',token,{...rally,actionId:'stale'}),/STALE_MATCH/);
 for(let n=1;n<11;n++)await send('RALLY_WON',0,`rally-${n+1}`);
 let c=await get();assert.equal(c.match.engine.gameOver,true);assert.equal(c.match.clock.status,'paused');
 c=await send('SUBMIT_RESULT',undefined,'submit-1');assert.equal(c.match.status,'result_pending');validateConnection(c);
 fixture.organizer('assign');assert.equal((await get()).match.id,initial.match.id);
 await assert.rejects(send('UNDO',undefined,'undo-after-submit'),/MATCH_LOCKED/);
 fixture.organizer('confirm');assert.equal((await get()).match.status,'completed');fixture.organizer('assign');
 c=await get();assert.notEqual(c.match.id,initial.match.id);assert.equal(c.assignment.id,initial.assignment.id);assert.deepEqual(c.match.engine.scores,[0,0]);
 await assert.rejects(fixture.execute(path,'POST',token,rally),/WRONG_MATCH/);
 fixture.organizer('revoke');assert.equal((await get()).status,'revoked');await assert.rejects(send('START',undefined,'revoked'));
});
test('late polling snapshots cannot roll connection state backward',()=>{
 const old={protocolVersion:1,connectionVersion:3,status:'unpaired',serverTime:new Date().toISOString(),match:null};
 const newer={...old,connectionVersion:5,status:'revoked'};
 assert.equal(acceptConnection(newer,old),newer);
});
test('bridge propagates upstream failure and rejects malformed successful payloads',async()=>{
 const config={base:'https://wrenque.test'};
 await assert.rejects(forwardWrenque('connection',{},'secret',config,async()=>{throw new Error('offline');}),{code:'CONNECTION_UNAVAILABLE'});
 await assert.rejects(forwardWrenque('connection',{},'secret',config,async()=>Response.json({error:{code:'ASSIGNMENT_REVOKED',message:'Access revoked'}},{status:403})),{code:'ASSIGNMENT_REVOKED'});
 await assert.rejects(forwardWrenque('connection',{},'secret',config,async()=>Response.json({protocolVersion:1,status:'approved'})),{code:'CONTRACT_MISMATCH'});
});
test('bridge fixes upstream destination and omits top-level secrets from public responses',async()=>{
 const data={protocolVersion:1,connectionVersion:0,status:'unpaired',serverTime:new Date().toISOString(),connectionToken:'do-not-expose'};
 const result=await forwardWrenque('connection',{url:'https://evil.test'},'device-secret',{base:'https://wrenque.test'},async(url,options)=>{
  assert.equal(url,'https://wrenque.test/api/pikol/connection');assert.equal(options.headers.Authorization,'Bearer device-secret');assert.equal(options.redirect,'error');return Response.json(data);
 });assert.equal(result.connectionToken,undefined);
});

test('scanner decoder recognizes a rendered Wrenque invitation QR',async()=>{
 const {default:QRCode}=await import('qrcode');const {default:jsQR}=await import('jsqr');
 const matrix=QRCode.create(qr).modules, scale=5, margin=4, size=(matrix.size+margin*2)*scale;
 const rgba=new Uint8ClampedArray(size*size*4);
 for(let y=0;y<size;y++)for(let x=0;x<size;x++){
  const mx=Math.floor(x/scale)-margin,my=Math.floor(y/scale)-margin;
  const black=mx>=0&&my>=0&&mx<matrix.size&&my<matrix.size&&matrix.get(my,mx);
  const i=(y*size+x)*4;rgba[i]=rgba[i+1]=rgba[i+2]=black?0:255;rgba[i+3]=255;
 }
 const decoded=jsQR(rgba,size,size);assert.ok(decoded);assert.equal(parseInvitation(decoded.data),invitationToken);
});

test('outbound action validation rejects wrong endpoint types and missing identity',()=>{
 const base={protocolVersion:1,actionId:'a',assignmentId:'s',assignmentGeneration:1,matchId:'m',expectedMatchVersion:0,action:{type:'START'}};
 assert.equal(upstreamRequest('start',base).path,'/api/pikol/matches/m/start');
 assert.throws(()=>upstreamRequest('action',base));assert.throws(()=>upstreamRequest('start',{...base,assignmentId:null}));
 assert.throws(()=>upstreamRequest('request',{invitationToken,requestId:'r',umpireDisplayName:'   '}));
});

test('winning rally undo reopens the game paused and result cannot be submitted early',()=>{
 let m=createAssignedMatch({id:'m',teams,rules:{...rules,targetScore:1}});
 const send=(type,team)=>{m=applyScoringAction(m,{matchId:m.id,expectedMatchVersion:m.version,action:{type,team}},1000);};
 send('START');assert.throws(()=>send('SUBMIT_RESULT'),/RESULT_NOT_READY/);
 send('RALLY_WON',0);assert.equal(m.engine.gameOver,false);send('RALLY_WON',0);assert.equal(m.engine.gameOver,true);
 send('UNDO');assert.equal(m.engine.gameOver,false);assert.equal(m.clock.status,'paused');assert.deepEqual(m.engine.scores,[1,0]);
});

test('new device session resets old authorization while late old-cookie responses are ignored',()=>{
 const old={protocolVersion:1,connectionVersion:5,status:'revoked',serverTime:new Date().toISOString(),match:null,deviceSessionExpiresAt:100};
 const fresh={...old,status:'unpaired',connectionVersion:0,deviceSessionExpiresAt:200};
 assert.equal(acceptConnection(old,fresh),fresh);assert.equal(acceptConnection(fresh,old),fresh);
});

test('invite codes normalize case, spaces and hyphens, and reject invalid or ambiguous values',()=>{
 assert.equal(normalizeInviteCode(' abcd-2345 '),'ABCD2345');
 for(const value of ['',null,'ABCD234','ABCD23456','ABCD-01IO','ABCD_2345'])assert.throws(()=>normalizeInviteCode(value));
 assert.deepEqual(upstreamRequest('preview',{inviteCode:'abcd-2345'}).body,{protocolVersion:1,inviteCode:'ABCD2345'});
 assert.throws(()=>upstreamRequest('preview',{inviteCode:'ABCD2345',invitationToken}));
});
test('invite code preview and access request use the same approval-gated workflow',async()=>{
 const fixture=createFixture();
 const preview=upstreamRequest('preview',{inviteCode:'abcd-2345'});
 const result=await fixture.execute(preview.path,preview.method,'code-device',preview.body);
 assert.equal(result.context.court.id,'court-1');
 const request=upstreamRequest('request',{inviteCode:'abcd-2345',requestId:'code-request',umpireDisplayName:'Gwen'});
 assert.equal(request.body.invitationToken,undefined);
 const pending=await fixture.execute(request.path,request.method,'code-device',request.body);
 assert.equal(pending.status,'pending');assert.equal(pending.match,null);
 await assert.rejects(fixture.execute(preview.path,preview.method,'code-device',{inviteCode:'ZZZZ9999'}),{status:410});
 fixture.organizer('approve');assert.equal((await fixture.execute('/api/pikol/connection','GET','code-device')).status,'approved');
});
