'use client';

import PikolScoreLogo from '@/components/ui/PikolScoreLogo';
import { useEffect, useState } from 'react';
import { ArrowLeft, Clock3, Pause, Play, CircleHelp, Settings, Undo2, Info, Check } from 'lucide-react';
import styles from './CleanScoring.module.css';
import ScoreCallCard from './ScoreCallCard';
import ScoringSettingsModal from './ScoringSettingsModal';

const tips = [
  ['Rally buttons', 'Tap the team that won the rally. Points and serving update automatically.'],
  ['Who serves?', 'The badge marks the serving team. In doubles, the number shows their first or second service turn.'],
  ['Call the score', 'Read the serving team’s score first, then the receiving team’s score. In doubles, finish with the server number.'],
  ['Match timer', 'Shows elapsed game time. Pause stops the timer and rally entry; Resume continues both.'],
  ['Undo', 'Restores the previous score and serving turn. Undoing a winning rally reopens the game paused.'],
];

export default function CleanScoring({ restoreError, recoveryNotice, onRetrySave, onResetRecovery, state, timer, engine, disabled, sync, saveStatus, courtNumber, isBasic, isMatchOver, canUndo, canRedo, onRally, onUndo, onRedo, onLog, onEnd, onSummary, onBack, onTeamName, onTargetScore, onStartingTeam, message, duration, voice, settingsOpen: settings, onSettingsChange: setSettings }) {
  const [tip, setTip] = useState(-1);
  useEffect(() => { try { if (!localStorage.getItem('pikolscore_scoring_tips_v1')) setTip(0); } catch {} }, []);
  const dismiss = () => { setTip(-1); try { localStorage.setItem('pikolscore_scoring_tips_v1', 'done'); } catch {} };
  const teams = state?.teamNames || ['Team A', 'Team B'];
  const scores = state?.scores || [0, 0];
  const serving = state?.servingTeam ?? 0;
  const doubles = state?.format !== 'singles';
  const paused = timer.status === 'paused';
  const cloudStatus = sync?.pendingCount > 0 ? `${sync.pendingCount} changes pending` : sync?.syncStatus === 'synced' ? 'Saved to cloud' : sync?.syncStatus === 'offline' ? 'Offline · changes pending' : sync?.syncStatus === 'error' ? 'Save failed · check connection' : 'Saving…';
  const localError = saveStatus === 'error' || timer.saveStatus === 'error';
  const saved = sync?.isEnabled ? cloudStatus : localError ? 'Not saved · browser storage unavailable' : saveStatus === 'saved' && (!timer.isElapsed || timer.saveStatus === 'saved') ? 'Saved on this device' : 'Ready to score';
  const tipText = tip === 1 && !doubles ? 'The badge marks the serving team. Singles uses one service turn.' : tip === 3 && !timer.isElapsed ? 'Elapsed time is shown above. This existing timed game still ends when its countdown reaches zero.' : tips[tip]?.[1];
  return <main className={styles.page}>
    <header className={styles.header}>
      <div className={styles.brand}><PikolScoreLogo size="lg" variant="light" /><span>by DinkVision</span></div>
      <div className={styles.clockGroup}>
        <span className={styles.clock} aria-label={`Elapsed time ${duration}`}><Clock3 aria-hidden="true" />{duration}</span>
        <button disabled={disabled || isMatchOver} onClick={timer.toggle}>{timer.status === 'running' ? <Pause aria-hidden="true" /> : <Play aria-hidden="true" />}{timer.status === 'running' ? 'Pause' : paused ? 'Resume' : 'Start game'}</button>
      </div>
      <span className={styles.court}>{courtNumber ? `Court ${String(courtNumber).padStart(2, '0')}` : isBasic ? 'Basic Scoring' : 'Scoreboard'}</span>
      <div className={styles.tools}>
        <button onClick={() => setTip(0)}><CircleHelp aria-hidden="true" />Help</button>
        <button aria-label="Scoring settings" aria-haspopup="dialog" aria-expanded={settings} onClick={() => setSettings(!settings)}><Settings aria-hidden="true" /></button>
      </div>
    </header>
    {restoreError && <section className={styles.recovery} role="alert"><strong>Saved game could not be restored</strong><p>Your saved data has not been replaced. Reload to try again, or start fresh to replace the unreadable game.</p><button onClick={() => window.location.reload()}>Try reloading</button> <button onClick={onResetRecovery}>Replace unreadable game</button></section>}
    {timer.recoveryNotice && <p className={styles.recovery} role="alert">{timer.recoveryNotice}</p>}
    {!restoreError && recoveryNotice && <p className={styles.recovery} role="status">{recoveryNotice}</p>}
    {!restoreError && localError && <section className={styles.recovery} role="alert"><p>Changes are only in memory. Keep this tab open until saving succeeds.</p><button onClick={onRetrySave}>Retry saving</button></section>}
    <div className={styles.subtitle}>{doubles ? 'Doubles' : 'Singles'} · Game to {state?.targetScore || engine.targetScore} · Win by {state?.winBy || engine.winBy}{!timer.isElapsed && <span> · Timed game: {timer.formattedTime} remaining</span>}</div>
    {isBasic && state && timer.status === 'idle' && !isMatchOver && !canUndo && !canRedo && !state.log?.length && scores.every(score => score === 0) && <section className={styles.startingTeam} aria-label="Starting team">
      <div><strong>Who serves first?</strong><p>Choose before starting. {doubles ? 'Opening call: 0–0–2.' : 'Opening call: 0–0.'}</p></div>
      <div className={styles.startingChoices} role="group" aria-label="Who serves first?">
        {teams.map((name, team) => <button key={team} type="button" aria-pressed={serving === team} disabled={disabled} onClick={() => onStartingTeam(team)}>{serving === team && <Check aria-hidden="true" />}{name}</button>)}
      </div>
    </section>}
    <ScoringSettingsModal voice={voice} open={settings} onClose={() => setSettings(false)} state={state}
      disabled={disabled} isMatchOver={isMatchOver} isBasic={isBasic} paused={paused} canRedo={canRedo}
      onTargetScore={onTargetScore} onTeamName={onTeamName} onLog={onLog} onRedo={onRedo} onBack={onBack} saveStatus={saveStatus} />
    {tip >= 0 && <section className={styles.tip} aria-label="Scoring walkthrough" aria-live="polite">
      <div><strong>{tips[tip][0]}</strong><p>{tipText}</p></div>
      <span>{tip + 1} / {tips.length}</span><button onClick={dismiss}>Skip</button><button onClick={() => tip === tips.length - 1 ? dismiss() : setTip(tip + 1)}>{tip === tips.length - 1 ? 'Done' : 'Next'}</button>
    </section>}
    <div className={styles.status} role="status" aria-live="polite">
      {disabled && !state?.gameOver ? 'Scoring is unavailable while loading or in view-only mode.' : isMatchOver ? `${state?.endedEarly ? 'Ended early · No winner' : state?.winnerName || 'Game'}${state?.winnerName ? ' wins' : state?.endedEarly ? '' : ' complete'} · ${scores.join('–')} · Duration ${duration}` : paused ? 'Game paused — Resume to enter the next rally.' : message || (timer.status === 'idle' ? 'Start the game, or tap the first rally winner to begin.' : 'Tap the team that won the rally.')}
    </div>
    {voice?.pill && <div className={styles.voiceStatus} role="status">{voice.pill}</div>}
    {voice?.active && <button className={styles.voiceStop} onClick={voice.toggle}>Microphone on · Stop voice scoring</button>}
    <div className={styles.teams}>
      {teams.map((name, i) => <section key={i} className={`${styles.team} ${serving === i ? styles.serving : ''}`} aria-label={`${name}: ${scores[i]}`}>
        <h1>{name}</h1><div className={styles.score}>{scores[i]}</div>
        <div className={styles.badge}>{serving === i ? <><span>Serving{doubles ? ` · ${state?.serverNumber ?? 2}` : ''}</span><button aria-label="Explain serving turn" onClick={() => setTip(1)} onFocus={() => setTip(1)}><Info aria-hidden="true" /></button></> : 'Receiving'}</div>
      </section>)}
    </div>
    <ScoreCallCard state={state} isMatchOver={isMatchOver} />
    <div className={styles.rallies}>
      {teams.map((name, i) => <div key={i}><button className={serving === i ? styles.primary : styles.secondary} disabled={disabled || paused || isMatchOver} onClick={event => { if (event.detail > 1) return; onRally(i, state?.log?.length || 0); }}>{name} won rally</button><p>{!isMatchOver && engine.previewRally(i).message}</p></div>)}
    </div>
    <footer className={styles.footer}>
      <button disabled={disabled || !canUndo} onClick={onUndo}><Undo2 aria-hidden="true" />Undo last rally</button>
      <span role="status" className={localError ? styles.error : ''}>{saved.startsWith('Saved') && <Check aria-hidden="true" />}{saved}</span>
      {isMatchOver ? <button disabled={disabled} onClick={onSummary}>View result</button> : <button disabled={disabled} onClick={onEnd}>End game</button>}
    </footer>
    {sync?.toastMessage && <p role="alert" className={styles.error}>{sync.toastMessage}</p>}
    <span className={styles.sr} aria-live="polite">{state?.liveAnnouncement}</span>
  </main>;
}
