export async function wrenqueRequest(operation, body, fetchImpl=fetch) {
  let response;
  try { response=await fetchImpl(`/api/wrenque/${operation}`,{method:body?'POST':'GET',headers:body?{'Content-Type':'application/json'}:undefined,body:body?JSON.stringify(body):undefined,cache:'no-store',signal:AbortSignal.timeout(12000)}); }
  catch { const error=new Error('Connection interrupted. Reconnect and retry the pending action.'); error.code='CONNECTION_UNAVAILABLE';throw error; }
  const data=await response.json().catch(()=>null);
  if (!response.ok || !data) {const error=new Error(data?.error?.message || 'Wrenque returned an unreadable response.'); error.code=data?.error?.code || 'UPSTREAM_ERROR';error.status=response.status;throw error;}
  return data;
}
export function pendingStorageKey() {return 'pikolscore_wrenque_pending_v1';}
