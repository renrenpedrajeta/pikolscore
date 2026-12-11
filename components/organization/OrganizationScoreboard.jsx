 'use client';
import PikolScoreLogo from '@/components/ui/PikolScoreLogo';
import { useEffect, useMemo, useState } from 'react';
import { Clock3, Pause, Play, Settings, Undo2, Check } from 'lucide-react';
import { PickleballEngine } from '@/lib/engine';
import { elapsedMilliseconds, formatElapsed } from '@/lib/elapsed-clock';
import ScoreCallCard from '@/components/scoreboard/ScoreCallCard';
import ScoringDialog from '@/components/scoreboard/ScoringDialog';
import styles from '@/components/scoreboard/CleanScoring.module.css';
import org from './Organization.module.css';

export default function OrganizationScoreboard({bridge,onRelease}) {
  const {connection,busy,online,pending,lastRead,command,retry,error}=bridge;
  const match=connection.match;
  const [dialog,setDialog]=useState(null), [tick,setTick]=useState(Date.now()), [localError,setLocalError]=useState('');
  useEffect(()=>{const t=setInterval(()=>setTick(Date.now()),500);return()=>clearInterval(t);},[]);
  useEffect(()=>{setDialog(null);setLocalError('');},[match.id]);
  const engine=useMemo(()=>{const e=new PickleballEngine();e.restoreSnapshot(JSON.stringify(match.engine));e.teamNames=match.teams.map(t=>t.name);return e;},[match]);
  const state=engine.getState();
  const connected=online && tick-lastRead<6500;
  const now=Date.parse(connection.serverTime)+(connected?Math.max(0,tick-lastRead):0);
  const duration=formatElapsed(elapsedMilliseconds(match.clock,now)/1000);
  const locked=busy || !connected || Boolean(pending);
  const final=['result_pending','review_required','completed'].includes(match.status);
  const paused=match.clock.status==='paused';
  async function act(type,team){setLocalError('');try{await command(type,team);if(type==='SUBMIT_RESULT')setDialog(null);}catch(e){setLocalError(e.message);}}
  const message=match.status==='result_pending'?'Result submitted — awaiting organizer confirmation.':match.status==='review_required'?'The organizer flagged this result for review. Scoring remains locked until it is reopened.':match.status==='completed'?'Match confirmed. Waiting for the organizer to assign the next match.':state.gameOver?'Game finished. Review and submit the result to the organizer.':paused?'Match paused. Resume before entering the next rally.':'Tap the team that won the rally.';
  return <>
    <div className={org.scoreBanner}><span>{connection.context.organization.name} · {connection.context.court.name} · Umpire: {connection.assignment.umpireName}</span><span>{connected?'Connected to Wrenque':'Reconnecting — scoring locked'}</span><button onClick={()=>setDialog('disconnect')}>Disconnect</button></div>
    {(error || localError || pending) && <div className={org.scoreError} role="alert"><span>{localError || error?.message || 'An action is awaiting confirmation. Retry safely using the same action ID.'}</span>{pending && <button disabled={!connected || busy} onClick={()=>retry().catch(e=>setLocalError(e.message))}>Retry pending action</button>}</div>}
    <main className={styles.page}>
      <header className={styles.header}><div className={styles.brand}><PikolScoreLogo size="lg" variant="light" /><span>by DinkVision</span></div><div className={styles.clockGroup}><span className={styles.clock}><Clock3 aria-hidden="true"/>{duration}</span><button disabled={locked || final || state.gameOver} onClick={()=>act(paused?'RESUME':'PAUSE')}>{paused?<Play aria-hidden="true"/>:<Pause aria-hidden="true"/>}{paused?'Resume':'Pause'}</button></div><span className={styles.court}>{connection.context.court.name}</span><button aria-label="Organization scoring settings" onClick={()=>setDialog('settings')}><Settings aria-hidden="true"/></button></header>
      <div className={styles.subtitle}>{state.format==='doubles'?'Doubles':'Singles'} · Game to {state.targetScore} · Win by {state.winBy} · Rules set by organizer</div>
      <div className={styles.status} role="status">{message}</div>
      <div className={styles.teams}>{match.teams.map((team,i)=><section key={team.id} className={`${styles.team} ${state.servingTeam===i&&!final?styles.serving:''}`}><h1>{team.name}</h1><p className={org.players}>{team.players.map(p=>p.name).join(' & ')}</p><div className={styles.score}>{state.scores[i]}</div><div className={styles.badge}>{final?(state.winner===i?'Winner':'Final score'):state.servingTeam===i?`Serving${state.format==='doubles'?` · ${state.serverNumber}`:''}`:'Receiving'}</div></section>)}</div>
      <ScoreCallCard state={state} isMatchOver={state.gameOver || final}/>
      {!final && <div className={styles.rallies}>{match.teams.map((team,i)=><div key={team.id}><button className={state.servingTeam===i?styles.primary:styles.secondary} disabled={locked || paused || state.gameOver || Boolean(dialog)} onClick={e=>{if(e.detail<=1)act('RALLY_WON',i);}}>{team.name} won rally</button><p>{!state.gameOver&&engine.previewRally(i).message}</p></div>)}</div>}
      <footer className={styles.footer}><button disabled={locked || final || !match.canUndo} onClick={()=>act('UNDO')}><Undo2 aria-hidden="true"/>Undo last rally</button><span role="status">{busy?'Saving to Wrenque…':pending?'Action awaiting confirmation':connected?<><Check aria-hidden="true"/>Saved to Wrenque</>:'Last acknowledged score'}</span><button disabled={locked || final || !state.gameOver} onClick={()=>setDialog('result')}>{final?'Result submitted':'Submit result'}</button></footer>
      <ScoringDialog open={Boolean(dialog)} onDismiss={()=>setDialog(null)} title={dialog==='result'?'Submit match result':dialog==='disconnect'?'Disconnect from court':'Organization scoring settings'} titleId="organization-dialog" description={dialog==='result'?'The organizer must confirm this result before the next match can be assigned.':dialog==='disconnect'?'Your match stays saved in Wrenque. Organizer approval is required to connect again.':'Match assignments and rules are managed in Wrenque.'} busy={busy}
        footer={dialog==='result'?<><button onClick={()=>setDialog(null)}>Keep reviewing</button><button data-initial-focus="true" disabled={locked || final} onClick={()=>act('SUBMIT_RESULT')}>{busy?'Submitting…':'Submit to organizer'}</button></>:dialog==='disconnect'?<><button onClick={()=>setDialog(null)}>Stay connected</button><button disabled={locked} onClick={()=>onRelease().catch(e=>setLocalError(e.message))}>Disconnect</button></>:<button data-initial-focus="true" onClick={()=>setDialog(null)}>Done</button>}>
        {dialog==='result'?<div><p className={org.resultScore}>{state.scores.join(' – ')}</p><p className={org.dialogText}>{state.winnerName} wins. Scoring locks after submission.</p></div>:dialog==='settings'?<><dl className={org.ruleList}><div><dt>Target</dt><dd>{state.targetScore} · Win by {state.winBy}</dd></div><div><dt>Scoring</dt><dd>Side-out · {state.format}</dd></div><div><dt>Court</dt><dd>{connection.context.court.name}</dd></div><div><dt>Umpire</dt><dd>{connection.assignment.umpireName}</dd></div></dl><p className={org.dialogText}>Tap the rally winner, not a point total. Serving and points update after Wrenque accepts the action. Undo restores the previous rally; an undone winning rally resumes paused.</p><h3>Match history</h3><ol className={org.log}>{state.log.map((entry,i)=><li key={i}>{entry.message || entry.m} · {entry.call || entry.sc}</li>)}</ol>{!state.log.length&&<p>No rallies yet.</p>}</>:<p className={org.dialogText}>Disconnecting releases your umpire access. It does not abandon, reset, or finalize the match.</p>}
        {localError&&<p role="alert" className={styles.error}>{localError}</p>}
      </ScoringDialog>
    </main>
  </>;
}
