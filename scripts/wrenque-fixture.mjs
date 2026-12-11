// LOCAL TEST DOUBLE ONLY. No real Wrenque, Supabase or production records are used.
import { createServer } from 'node:http';
import { pathToFileURL } from 'node:url';
import { createAssignedMatch, applyScoringAction, publicMatch } from '../lib/wrenque/scoring.js';
export const inviteCode='ABCD2345';
export const invitationToken='local_fixture_invitation_0123456789abcdef';
export const context={organization:{id:'org-test',name:'Wrenque Test Club'},session:{id:'session-test',name:'Integration rehearsal'},court:{id:'court-1',name:'Court 1'}};
export const teams=[{id:'team-a',name:'Team A',players:[{id:'eco',name:'Eco'},{id:'kar',name:'Kar'}]},{id:'team-b',name:'Team B',players:[{id:'leslie',name:'Leslie'},{id:'nina',name:'Nina'}]}];
export const rules={rulesVersion:'pikolscore.sideout.v1',scoringType:'side-out',format:'doubles',targetScore:11,winBy:2,initialServingTeam:0};
export function createFixture() {
  const devices=new Map();let counter=0,sequence=0,occupied=null;const operations=new Map();
  const output=d=>({protocolVersion:1,connectionVersion:d.version,status:d.status,serverTime:new Date().toISOString(),context:d.status==='unpaired'?undefined:context,assignment:d.status==='approved'?d.assignment:undefined,match:d.status==='approved'&&d.match?publicMatch(d.match):null});
  function fail(code,status=409){const error=new Error(code);error.code=code;error.status=status;throw error;}
  async function execute(path,method,token,body={}) {
    let d=devices.get(token);if(!d){d={status:'unpaired',version:0};devices.set(token,d);}
    if(path==='/api/pikol/connection') return output(d);
    if(path==='/api/pikol/invitations/preview') {if(!(body.invitationToken===invitationToken && body.inviteCode===undefined) && !(body.inviteCode===inviteCode && body.invitationToken===undefined))fail('INVITATION_EXPIRED',410);return {protocolVersion:1,context,expiresAt:new Date(Date.now()+300000).toISOString()};}
    if(path==='/api/pikol/requests') {
      if(!(body.invitationToken===invitationToken && body.inviteCode===undefined) && !(body.inviteCode===inviteCode && body.invitationToken===undefined))fail('INVALID_INVITATION',410);
      if(d.status==='pending'&&d.requestId===body.requestId)return output(d);
      if(occupied && occupied!==token)fail('COURT_OCCUPIED');
      if(['approved','pending'].includes(d.status))fail('ALREADY_CONNECTED');
      d.status='pending';d.name=body.umpireDisplayName;d.requestId=body.requestId;d.version=++counter;return output(d);
    }
    if(path==='/api/pikol/assignment/release'){if(occupied===token)occupied=null;d.status='released';d.match=null;d.version=++counter;return output(d);}
    if(path.startsWith('/api/pikol/matches/')) {
      if(d.status!=='approved')fail('ASSIGNMENT_REVOKED',403);
      if(body.assignmentId!==d.assignment.id || body.assignmentGeneration!==d.assignment.generation)fail('ASSIGNMENT_REVOKED',403);
      if(d.match?.id!==body.matchId || path.split('/')[4]!==body.matchId)fail('WRONG_MATCH');
      const key=token+':'+body.actionId;const old=operations.get(key);
      if(old){if(old!==JSON.stringify(body))fail('ACTION_ID_REUSED');return output(d);}
      try {d.match=applyScoringAction(d.match,body);}catch(e){fail(e.message);}
      operations.set(key,JSON.stringify(body));d.version=++counter;return output(d);
    }
    fail('NOT_FOUND',404);
  }
  function organizer(action) {
    for(const [token,d] of devices) {
      if(action==='approve'&&d.status==='pending'){if(occupied&&occupied!==token)continue;occupied=token;d.status='approved';d.assignment={id:'assignment-'+(++sequence),generation:sequence,umpireName:d.name};}
      else if(action==='assign'&&d.status==='approved'&&(!d.match || d.match.status==='completed')) d.match=createAssignedMatch({id:'match-'+(++sequence),teams,rules});
      else if(action==='confirm'&&d.status==='approved'&&d.match?.status==='result_pending'){d.match.status='completed';d.match.version++;}
      else if(action==='revoke'&&d.status==='approved'){d.status='revoked';occupied=null;}
      else if(action==='reject'&&d.status==='pending') d.status='rejected';
      else if(action==='close'&&['approved','pending'].includes(d.status)){d.status='session_closed';occupied=null;}
      else continue;
      d.version=++counter;
    }
  }
  return {execute,organizer};
}
export function fixtureServer(port=4123) {
  const fixture=createFixture();
  const server=createServer(async(req,res)=> {
    try {
      let raw='';for await (const c of req)raw+=c;const body=raw?JSON.parse(raw):{};
      if(req.url.startsWith('/__test/')){fixture.organizer(req.url.split('/').pop());res.writeHead(200,{'Content-Type':'application/json'});res.end('{"ok":true}');return;}
      const result=await fixture.execute(req.url,req.method,(req.headers.authorization||'').replace(/^Bearer /,''),body);
      res.writeHead(200,{'Content-Type':'application/json'});res.end(JSON.stringify(result));
    } catch(e){res.writeHead(e.status||500,{'Content-Type':'application/json'});res.end(JSON.stringify({error:{code:e.code||'FIXTURE_ERROR',message:e.message}}));}
  });
  return server.listen(port,'127.0.0.1',()=>console.log(`Wrenque TEST DOUBLE listening on 127.0.0.1:${port}`));
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href)fixtureServer();
