import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import { validateConnection, validateContext, invitationSelector } from './protocol.js';
export const COOKIE_NAME='pikolscore_wrenque_device';
export class BridgeError extends Error {
  constructor(message, status=502, code='UPSTREAM_ERROR') { super(message); this.status=status; this.code=code; }
}
export function bridgeConfig(env=process.env) {
  if (!env.WRENQUE_API_BASE_URL || !/^[a-fA-F0-9]{64}$/.test(env.WRENQUE_COOKIE_SECRET || '')) throw new BridgeError('Wrenque is not connected yet. Its API address and secure connection key must be configured.',503,'INTEGRATION_NOT_CONFIGURED');
  const base=new URL(env.WRENQUE_API_BASE_URL);
  const local=['localhost','127.0.0.1','[::1]'].includes(base.hostname);
  if (base.username || base.password || base.search || base.hash || (base.protocol!=='https:' && !(base.protocol==='http:' && local && env.WRENQUE_ALLOW_LOCAL_HTTP==='true'))) throw new BridgeError('Invalid Wrenque API configuration.',503,'INTEGRATION_NOT_CONFIGURED');
  return { base:base.href.replace(/\/$/,''), key:Buffer.from(env.WRENQUE_COOKIE_SECRET,'hex') };
}
export function sealDevice(value,key) {
  const iv=randomBytes(12); const cipher=createCipheriv('aes-256-gcm',key,iv);
  const data=Buffer.concat([cipher.update(JSON.stringify(value),'utf8'),cipher.final()]);
  return Buffer.concat([iv,cipher.getAuthTag(),data]).toString('base64url');
}
export function openDevice(cookie,key,now=Date.now()) {
  try {
    const data=Buffer.from(cookie,'base64url');const decipher=createDecipheriv('aes-256-gcm',key,data.subarray(0,12));decipher.setAuthTag(data.subarray(12,28));
    const value=JSON.parse(Buffer.concat([decipher.update(data.subarray(28)),decipher.final()]).toString('utf8'));
    if (!/^[A-Za-z0-9_-]{43}$/.test(value.token) || value.expiresAt<=now) return null;
    return value;
  } catch { return null; }
}
export function newDevice(now=Date.now()) { return { token:randomBytes(32).toString('base64url'), expiresAt:now+12*60*60*1000 }; }
export function upstreamRequest(operation,body={}) {
  const validId=value=>typeof value==='string' && /^[A-Za-z0-9_-]{1,128}$/.test(value);
  const reject=()=>{throw new BridgeError('Invalid integration request.',400,'INVALID_REQUEST');};
  let invitation;
  if(['preview','request'].includes(operation)) {
    try {invitation=invitationSelector(body);} catch(e) {throw new BridgeError(e.message,400,'INVALID_INVITATION');}
  }
  if(operation==='request' && (!validId(body.requestId) || typeof body.umpireDisplayName!=='string' || !body.umpireDisplayName.trim() || body.umpireDisplayName.length>80 || /[\x00-\x1f]/.test(body.umpireDisplayName))) reject();
  if(operation==='release' && !validId(body.actionId)) reject();
  if(['start','action','result'].includes(operation)) {
    if(body.protocolVersion!==1 || !validId(body.actionId) || !validId(body.assignmentId) || !Number.isSafeInteger(body.assignmentGeneration) || body.assignmentGeneration<0 || !Number.isSafeInteger(body.expectedMatchVersion) || body.expectedMatchVersion<0) reject();
    const allowed=operation==='start'?['START']:operation==='result'?['SUBMIT_RESULT']:['RALLY_WON','UNDO','PAUSE','RESUME'];
    if(!allowed.includes(body.action?.type) || (body.action.type==='RALLY_WON' && ![0,1].includes(body.action.team))) reject();
  }
  const matchId=body.matchId;
  if (['start','action','result'].includes(operation) && !/^[A-Za-z0-9_-]{1,128}$/.test(matchId||'')) throw new BridgeError('Invalid match ID.',400,'INVALID_REQUEST');
  switch(operation) {
    case 'connection': return {path:'/api/pikol/connection',method:'GET'};
    case 'preview': return {path:'/api/pikol/invitations/preview',method:'POST',body:{protocolVersion:1,...invitation}};
    case 'request': return {path:'/api/pikol/requests',method:'POST',body:{protocolVersion:1,requestId:body.requestId,...invitation,umpireDisplayName:body.umpireDisplayName}};
    case 'release': return {path:'/api/pikol/assignment/release',method:'POST',body:{protocolVersion:1,actionId:body.actionId}};
    case 'start': case 'action': case 'result': return {path:`/api/pikol/matches/${matchId}/${operation==='action'?'actions':operation}`,method:'POST',body};
    default: throw new BridgeError('Unknown integration operation.',404,'NOT_FOUND');
  }
}
export async function forwardWrenque(operation, body, token, config, fetchImpl=fetch) {
  const target=upstreamRequest(operation,body);
  let response;
  try { response=await fetchImpl(config.base+target.path,{method:target.method,headers:{'Content-Type':'application/json','Authorization':`Bearer ${token}`,'X-PikolScore-Protocol':'1'},body:target.body?JSON.stringify(target.body):undefined,cache:'no-store',redirect:'error',signal:AbortSignal.timeout(10000)}); }
  catch { throw new BridgeError('Cannot reach Wrenque. Reconnect to verify the last action before continuing.',503,'CONNECTION_UNAVAILABLE'); }
  const data=await response.json().catch(()=>null);
  if (!response.ok) throw new BridgeError(typeof data?.error?.message==='string'?data.error.message:'Wrenque rejected the request.',response.status, data?.error?.code || 'UPSTREAM_ERROR');
  if (!data || data.protocolVersion!==1) throw new BridgeError('Wrenque returned an incompatible response.',502,'CONTRACT_MISMATCH');
  try {
    if(operation==='preview') {validateContext(data.context); if (!Number.isFinite(Date.parse(data.expiresAt))) throw new Error('Missing invitation expiry.');}
    else validateConnection(data);
  } catch(error) {throw new BridgeError(error.message,502,'CONTRACT_MISMATCH');}
  // Only documented public fields leave the bridge. Device credentials are never returned.
  if(operation==='preview') return {protocolVersion:1,context:data.context,expiresAt:data.expiresAt};
  return {protocolVersion:1,status:data.status,connectionVersion:data.connectionVersion,serverTime:data.serverTime,context:data.context,assignment:data.assignment,match:data.match || null,reason:data.reason || null};
}
