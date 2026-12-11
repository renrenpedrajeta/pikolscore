 'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import { acceptConnection, actionEnvelope, TERMINAL_CONNECTIONS } from '@/lib/wrenque/protocol';
import { pendingStorageKey, wrenqueRequest } from '@/lib/wrenque/client';

export function useWrenque(enabled) {
  const [connection,setConnection]=useState(null);
  const [error,setError]=useState(null);
  const [busy,setBusy]=useState(false);
  const [online,setOnline]=useState(false);
  const [pending,setPending]=useState(null);
  const [lastRead,setLastRead]=useState(0);
  const latest=useRef(null), lock=useRef(false), reading=useRef(false), pendingRef=useRef(null), mounted=useRef(true);
  const remember=useCallback(value=> {
    if(value) sessionStorage.setItem(pendingStorageKey(),JSON.stringify(value));
    else sessionStorage.removeItem(pendingStorageKey());
    pendingRef.current=value; setPending(value);
  },[]);
  const apply=useCallback(data=> {
    if(!mounted.current) return;
    const accepted=acceptConnection(latest.current,data);
    latest.current=accepted;setConnection(accepted);setOnline(true);setLastRead(Date.now());
    const p=pendingRef.current;
    if(p && (TERMINAL_CONNECTIONS.includes(accepted.status) || (p.body.matchId && accepted.match?.id!==p.body.matchId))) {
      remember(null);
    }
  },[remember]);
  const refresh=useCallback(async()=> {
    if(lock.current || reading.current) return;
    reading.current=true;
    try {apply(await wrenqueRequest('connection'));setError(null);}
    catch(e) {if(mounted.current){setOnline(false);setError(e);}}
    finally {reading.current=false;}
  },[apply]);
  useEffect(()=> {
    mounted.current=true;
    if(!enabled) return;
    try {const p=JSON.parse(sessionStorage.getItem(pendingStorageKey()) || 'null');if(p && ['start','action','result','release'].includes(p.operation)){pendingRef.current=p;setPending(p);}}
    catch {setError(new Error('Browser recovery storage is unavailable. Enable storage before scoring.'));}
    refresh();const interval=setInterval(refresh,2000);
    const offline=()=>setOnline(false);
    window.addEventListener('offline',offline);window.addEventListener('online',refresh);
    return ()=>{mounted.current=false;clearInterval(interval);window.removeEventListener('offline',offline);window.removeEventListener('online',refresh);};
  },[enabled,refresh]);
  const perform=useCallback(async(operation,body,recoverable=false)=> {
    if(lock.current) throw new Error('Checking connection. Please try again.');
    lock.current=true;setBusy(true);setError(null);
    try {
      if(recoverable) remember({operation,body});
      const data=await wrenqueRequest(operation,body);
      if(operation!=='preview') apply(data);
      if(recoverable) remember(null);
      return data;
    } catch(e) {
      if(recoverable && e.status>=400 && e.status<500 && ![408,429].includes(e.status)) remember(null);
      setError(e);setOnline(false);throw e;
    } finally {lock.current=false;setBusy(false);}
  },[apply,remember]);
  const command=useCallback(async(type,team)=> {
    if(!online || Date.now()-lastRead>6500) throw new Error('Reconnect before scoring.');
    if(pendingRef.current) throw new Error('Resolve the pending action before scoring.');
    const body=actionEnvelope(latest.current,type,team,crypto.randomUUID());
    return perform(type==='START'?'start':type==='SUBMIT_RESULT'?'result':'action',body,true);
  },[online,lastRead,perform]);
  const retry=useCallback(async()=> {
    const p=pendingRef.current;
    if(!p || !online) return;
    if(p.body.matchId && (latest.current?.status!=='approved' || latest.current.match?.id!==p.body.matchId || latest.current.assignment?.id!==p.body.assignmentId || latest.current.assignment?.generation!==p.body.assignmentGeneration)) {
      remember(null);throw new Error('Assignment changed. This action will not be replayed.');
    }
    return perform(p.operation,p.body,true);
  },[online,perform,remember]);
  return {connection,error,busy,online:online && Date.now()-lastRead<6500,pending,lastRead,refresh,perform,command,retry};
}
