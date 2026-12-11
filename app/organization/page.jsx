 'use client';
import PikolScoreLogo from '@/components/ui/PikolScoreLogo';
import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import dynamic from 'next/dynamic';
import { QrCode, ArrowLeft, Building2, Check, Clock3 } from 'lucide-react';
import { supabase } from '@/config/supabase';
import { useWrenque } from '@/hooks/useWrenque';
import { parseInvitation, normalizeInviteCode, TERMINAL_CONNECTIONS } from '@/lib/wrenque/protocol';
import OrganizationScoreboard from '@/components/organization/OrganizationScoreboard';
import styles from '@/components/organization/Organization.module.css';
const QrScanner=dynamic(()=>import('@/components/organization/QrScanner'),{ssr:false});

function Context({value}) {return <dl className={styles.facts}>{['organization','session','court'].map(key=><div key={key}><dt>{key}</dt><dd>{value[key].name}</dd></div>)}</dl>;}
export default function OrganizationPage() {
  const router=useRouter();
  const [ready,setReady]=useState(false),[name,setName]=useState(''),[entryError,setEntryError]=useState('');
  const [scanning,setScanning]=useState(false),[raw,setRaw]=useState(''),[invitation,setInvitation]=useState(null),[notice,setNotice]=useState('');
  const [releaseConfirm,setReleaseConfirm]=useState(false);
  const bridge=useWrenque(ready);
  const {connection,error,busy,online,pending,perform,refresh,retry}=bridge;
  useEffect(()=>{let active=true;async function load(){try{const {data:{session},error:e}=await supabase.auth.getSession();if(e)throw e;if(!session){router.replace('/umpire');return;}const {data:profile}=await supabase.from('profiles').select('full_name').eq('id',session.user.id).maybeSingle();if(active){setName(profile?.full_name || session.user.user_metadata?.full_name || '');setReady(true);}}catch{if(active)setEntryError('Unable to load your scoring session. Return to scoring modes and try again.');}}load();return()=>{active=false;};},[router]);
  async function preview(value, useCode=false) {setScanning(false);setNotice('');setInvitation(null);try{const selector=useCode?{inviteCode:normalizeInviteCode(value)}:{invitationToken:parseInvitation(value)};const response=await perform('preview',selector);setInvitation({...response,selector,requestId:crypto.randomUUID()});setRaw('');}catch(e){setNotice(e.message);}}
  async function requestAccess(){setNotice('');try{if(!name.trim() || name.trim().length>80 || /[\x00-\x1f]/.test(name))throw new Error('Enter your name using 1–80 characters.');await perform('request',{...invitation.selector,requestId:invitation.requestId,umpireDisplayName:name.trim()});setInvitation(null);}catch(e){setNotice(e.message);}}
  async function release(){const result=await perform('release',{actionId:crypto.randomUUID()},true);setReleaseConfirm(false);setInvitation(null);return result;}
  if(!ready)return <main className={styles.loading}><p role="status">{entryError || 'Loading organization umpire…'}</p>{entryError&&<Link href="/modes">Back to modes</Link>}</main>;
  if(connection?.status==='approved' && connection.match && connection.match.status!=='assigned')return <OrganizationScoreboard bridge={bridge} onRelease={release}/>;
  const terminal=TERMINAL_CONNECTIONS.includes(connection?.status);
  const available=connection?.status==='unpaired' || terminal;
  const configured=error?.code!=='INTEGRATION_NOT_CONFIGURED';
  return <div className={styles.shell}>
    <header className={styles.top}><Link href="/modes"><ArrowLeft size={16} style={{display:'inline'}} aria-hidden="true"/> Scoring modes</Link><PikolScoreLogo size="md" /><span className={styles.eyebrow}>Organization Umpire</span></header>
    <main className={styles.content}>
      <p className={styles.eyebrow}>Connected scoring · Wrenque</p>
      <h1>{connection?.status==='pending'?'Waiting for approval':connection?.status==='approved'?(connection.match?'Your next match':'You’re connected'):invitation?'Review your court':'Connect to your court'}</h1>
      <p className={styles.muted}>Your organizer assigns the match. You handle the scoring.</p>
      <div className={styles.status} role="status"><span className={`${styles.dot} ${!online?styles.offline:''}`}/>{!configured?'Integration setup required':online?(connection?.status==='approved'?'Court access approved':connection?.status==='pending'?'Request pending · scoring is locked':'Wrenque is reachable'):'Connecting to Wrenque…'}</div>
      {(error || notice) && <div role="alert" className={styles.error}>{notice || error.message}{!configured&&<p>The Wrenque backend must implement the integration contract and be connected before you can pair a court. Basic Scoring remains available.</p>}<div className={styles.actions}><button disabled={busy} onClick={()=>{setNotice('');refresh();}}>Check connection</button></div></div>}
      {pending&&<div className={styles.notice} role="status">A previous action is awaiting confirmation.<div className={styles.actions}><button disabled={!online || busy} onClick={()=>retry().catch(e=>setNotice(e.message))}>Retry pending action</button></div></div>}
      {terminal&&<div className={styles.notice} role="status">{connection.status==='rejected'?'The organizer declined your request.':connection.status==='session_closed'?'The Wrenque session has ended.':connection.status==='released'?'You have disconnected from the court.':'Your court access was revoked. Request fresh approval to reconnect.'}{connection.reason&&<p>{connection.reason}</p>}</div>}
      {(available || !connection) && <section className={styles.card}>
        {!invitation?<><QrCode size={42} color="#00e5b8" aria-hidden="true"/><h2 className="text-2xl font-bold mt-4">Scan the organizer’s QR code</h2><p className={styles.muted}>Open the court invitation in Wrenque, then scan it here. Scanning requests access; the organizer approves it.</p>
          {scanning?<QrScanner onScan={preview} onClose={()=>setScanning(false)}/>:<div className={styles.actions}><button className={styles.primary} disabled={!online || busy || Boolean(pending)} onClick={()=>setScanning(true)}><QrCode size={19} aria-hidden="true"/>Scan QR code</button></div>}
          <details className="mt-6"><summary className="cursor-pointer">Use an invite code instead</summary><label className={styles.field}>Invite code<input value={raw} onChange={e=>setRaw(e.target.value.toUpperCase())} placeholder="ABCD-2345" maxLength={32} autoCapitalize="characters" autoComplete="off" spellCheck={false} aria-describedby="invite-code-help"/><span id="invite-code-help">Enter the 8-character code shown beside the QR in Wrenque.</span></label><button disabled={!online || busy || !raw.trim() || Boolean(pending)} onClick={()=>preview(raw,true)}>Review court</button></details>
        </>:<><Building2 size={36} color="#00e5b8" aria-hidden="true"/><Context value={invitation.context}/><p className={styles.muted}>Invitation expires {new Date(invitation.expiresAt).toLocaleTimeString()}.</p><label className={styles.field}>Your name<input value={name} onChange={e=>setName(e.target.value)} maxLength={80} autoComplete="name"/></label><p className={styles.notice}>Only this court’s organizer can approve your scoring access.</p><div className={styles.actions}><button onClick={()=>setInvitation(null)} disabled={busy}>Scan another court</button><button className={styles.primary} disabled={!online || busy || Boolean(pending) || Date.parse(invitation.expiresAt)<=Date.now()} onClick={requestAccess}>{busy?'Requesting…':'Request umpire access'}</button></div></>}
      </section>}
      {connection?.status==='pending'&&<section className={styles.card}><Clock3 size={38} color="#00e5b8" aria-hidden="true"/><Context value={connection.context}/><p className={styles.muted}>Your request has reached Wrenque. Keep this page open while the organizer approves it.</p><div className={styles.actions}><button disabled={!online || busy} onClick={()=>release().catch(e=>setNotice(e.message))}>Cancel request</button></div></section>}
      {connection?.status==='approved'&&<section className={styles.card}><Check size={38} color="#00e5b8" aria-hidden="true"/><Context value={connection.context}/><p className={styles.muted}>Umpire: {connection.assignment.umpireName}</p>
        {connection.match?<><div className={styles.roster}>{connection.match.teams.map(team=><div className={styles.team} key={team.id}><h2>{team.name}</h2>{team.players.map(player=><p key={player.id}>{player.name}</p>)}</div>)}</div><p className={styles.muted}>Side-out · {connection.match.rules.format} · Game to {connection.match.rules.targetScore} · Win by {connection.match.rules.winBy}<br/>First serving team: {connection.match.teams[connection.match.rules.initialServingTeam].name}</p><p className={styles.notice}>Review the players and rules. The timer begins when Wrenque accepts Start Match.</p><div className={styles.actions}><button className={styles.primary} disabled={!online || busy || Boolean(pending)} onClick={()=>bridge.command('START').catch(e=>setNotice(e.message))}>{busy?'Starting…':'Start Match'}</button></div></>:<><h2 className="text-2xl font-bold my-4">Awaiting next match</h2><p className={styles.muted}>The organizer will assign your next match. You stay connected to this court between games.</p></>}
        <div className={styles.actions}>{!releaseConfirm?<button disabled={busy} onClick={()=>setReleaseConfirm(true)}>Disconnect from court</button>:<><span>Release your court access?</span><button disabled={!online || busy || Boolean(pending)} onClick={()=>release().catch(e=>setNotice(e.message))}>Confirm disconnect</button><button onClick={()=>setReleaseConfirm(false)}>Stay connected</button></>}</div>
      </section>}
    </main>
  </div>;
}
