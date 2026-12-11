import test from 'node:test';
import assert from 'node:assert/strict';
import { confirmMatchResult } from '../lib/confirm-match-result.js';
import { assertSessionSynced, closeCloudSession, submitMatchResult } from '../lib/cloud-match-client.js';
import { dispatchMatchWebhook } from '../lib/match-results.js';

function database({ readError, eventsError, failWrite = 0, conflict = false, missing = false } = {}) {
  let row = missing ? null : { id: 'match-1', umpire_id: 'umpire', status: 'in_progress', version: 1, timer_status: 'running', player_names: {}, score_team0: 11, score_team1: 8 };
  let writes = 0;
  const client = { get row() { return row; }, get writes() { return writes; }, from(table) {
    let patch; const filters = [];
    const q = { select() { return q; }, eq(k,v) { filters.push([k,v]); return q; }, update(v) { patch=v; return q; },
      async order() { return { data: [], error: eventsError }; },
      async maybeSingle() {
        if (!patch) return { data: structuredClone(row), error: readError };
        writes++;
        if (writes === failWrite) return { error: new Error('database unavailable') };
        if (conflict || filters.some(([k,v]) => row?.[k] !== v)) return { data: null };
        row = { ...row, ...structuredClone(patch) }; return { data: structuredClone(row) };
      },
    }; return q;
  } }; return client;
}
const request = client => ({ client, userId: 'umpire', sessionId: 'match-1', clientSnapshot: { scores: [11,8] } });
const delivered = { configured: true, delivered: true };

test('read, event, missing session and write failures never dispatch a webhook', async () => {
  for (const fault of [{ readError: true }, { eventsError: true }, { missing: true }, { failWrite: 1 }, { conflict: true }]) {
    let sent=0; const client=database(fault);
    await assert.rejects(confirmMatchResult({ ...request(client), dispatch: async () => { sent++; return delivered; } }));
    assert.equal(sent,0);
  }
});
test('only assigned umpire can finalize, including when original owner differs', async () => {
  const client=database(); client.row.player_names.umpireId='someone-else';
  await assert.rejects(confirmMatchResult(request(client)), { status: 403 });
  assert.equal(client.writes,0);
});
test('result persists atomically before delivery and repeat confirmation reuses it', async () => {
  const client=database(); let sent=0;
  const dispatch=async () => { assert.equal(client.row.status,'completed'); assert.ok(client.row.player_names.confirmedResult); sent++; return delivered; };
  const first=await confirmMatchResult({ ...request(client), dispatch });
  const again=await confirmMatchResult({ ...request(client), clientSnapshot: { scores: [99,0] }, dispatch });
  assert.deepEqual(again.result,first.result); assert.equal(sent,1); assert.equal(client.row.score_team0,11);
});
test('failed delivery preserves saved result and retries delivery without resaving scores', async () => {
  const client=database();
  const first=await confirmMatchResult({ ...request(client), dispatch: async () => ({ configured: true, delivered: false }) });
  assert.equal(first.success,true); assert.equal(client.row.status,'completed');
  const next=await confirmMatchResult({ ...request(client), dispatch: async () => delivered });
  assert.deepEqual(next.result,first.result); assert.equal(next.webhook.delivered,true);
});
test('concurrent confirmation claims dispatch only once', async () => {
  const client=database(); let sent=0;
  const opts={ ...request(client), dispatch: async () => { sent++; return delivered; } };
  await Promise.allSettled([confirmMatchResult(opts),confirmMatchResult(opts)]);
  assert.equal(sent,1);
});
test('delivery receipt failure is explicit and lease prevents immediate resend', async () => {
  const client=database({failWrite:3}); let sent=0;
  const opts={ ...request(client), dispatch: async () => { sent++; return delivered; } };
  const first=await confirmMatchResult(opts); assert.equal(first.webhook.delivered,false);
  const retry=await confirmMatchResult(opts); assert.equal(retry.webhook.processing,true); assert.equal(sent,1);
});
test('UI submission rejects HTTP, malformed, network and missing auth failures', async () => {
  for (const response of [new Response('{"error":"Save failed"}',{status:500}),new Response('bad',{status:200}),Response.json({success:false})]) {
    await assert.rejects(submitMatchResult('token',{},async()=>response));
  }
  await assert.rejects(submitMatchResult('',{},async()=>{ throw new Error('must not fetch'); }),/expired/);
  await assert.rejects(submitMatchResult('token',{},async()=>{ throw new Error('offline'); }),/offline/);
});
test('UI distinguishes persisted results awaiting external delivery', async () => {
  await assert.rejects(submitMatchResult('token',{},async()=>Response.json({success:true,result:{sessionId:'match-1'},webhook:{configured:true,delivered:false}})),e=>e.resultSaved===true);
  assert.equal((await submitMatchResult('token',{},async()=>Response.json({success:true,result:{},webhook:{configured:false}}))).success,true);
});
test('close rejects RPC and invalid acknowledgements; pending changes block closure', async () => {
  for (const result of [{error:{message:'denied'}},{data:null},{data:{id:'other',status:'completed'}},{data:{id:'match-1',status:'in_progress'}}]) {
    await assert.rejects(closeCloudSession({rpc:async()=>result},'match-1','completed'));
  }
  await assert.rejects(closeCloudSession({rpc:async()=>{throw new Error('offline');}},'match-1','completed'));
  assert.throws(()=>assertSessionSynced({getQueue:()=>[{args:{p_session_id:'match-1'}}]},'match-1'),/waiting to sync/);
  assertSessionSynced({getQueue:()=>[{args:{p_session_id:'other'}}]},'match-1');
  assert.equal((await closeCloudSession({rpc:async()=>({data:{id:'match-1',status:'completed'}})},'match-1','completed')).status,'completed');
});
test('webhook retry sends stable idempotency key', async () => {
  const keys=[];
  const status=await dispatchMatchWebhook({sessionId:'match-1'},{webhookUrl:'https://example.test/hook',fetchImpl:async(url,options)=>{keys.push(options.headers['Idempotency-Key']);return new Response('',{status: keys.length===1?503:200});}});
  assert.equal(status.delivered,true); assert.deepEqual(keys,['match.concluded:match-1','match.concluded:match-1']);
});

test('expired delivery lease can recover using the same persisted result', async () => {
  const client=database({failWrite:3});
  const first=await confirmMatchResult({ ...request(client), now:()=> '2026-11-29T00:00:00Z', dispatch:async()=>delivered });
  const retry=await confirmMatchResult({ ...request(client), now:()=> '2026-11-29T00:02:00Z', dispatch:async()=>delivered });
  assert.deepEqual(first.result,retry.result); assert.equal(retry.webhook.delivered,true);
});
