'use client';

import { useEffect, useState } from 'react';
import { ArrowLeft, ClipboardList, RotateCw } from 'lucide-react';
import ScoringDialog from './ScoringDialog';
import styles from './ScoringDialog.module.css';

export default function ScoringSettingsModal({ open, onClose, state, disabled, isMatchOver, isBasic, paused, canRedo, onTargetScore, onTeamName, onLog, onRedo, onBack, saveStatus, voice }) {
  const [target, setTarget] = useState('11');
  const [error, setError] = useState('');
  const [applied, setApplied] = useState(false);
  const [names, setNames] = useState(['Team A', 'Team B']);
  useEffect(() => {
    if (!open) return;
    setTarget(String(state?.targetScore ?? 11));
    setNames(state?.teamNames || ['Team A', 'Team B']);
    setError(''); setApplied(false);
  }, [open]); // Drafts are refreshed on opening, not while the user edits.
  function commitName(index) {
    const name = names[index].trim();
    if (name) onTeamName(index, name);
    else setNames(current => current.map((value, i) => i === index ? state?.teamNames?.[index] || `Team ${index ? 'B' : 'A'}` : value));
  }
  return <ScoringDialog open={open} onDismiss={onClose} title="Scoring settings" titleId="scoring-settings-title"
    description="Adjust your teams and game rules, or review match tools."
    footer={<><p className={styles.footerNote}>{saveStatus === 'error' ? 'Changes could not be saved on this device.' : 'Team names apply when you leave the field.'}</p><button className={styles.primary} onClick={onClose}>Done</button></>}>
    <section className={styles.section}><h3>Teams</h3><div className={styles.names}>
      {names.map((name, index) => <label key={index}>Team {index ? 'B' : 'A'} name<input value={name} maxLength={80} disabled={disabled} onChange={event => setNames(current => current.map((value,i) => i === index ? event.target.value : value))} onBlur={() => commitName(index)} /></label>)}
    </div></section>
    <section className={`${styles.section} ${styles.rule}`}><h3>Game rules</h3>
      <form onSubmit={event => { event.preventDefault(); const problem = onTargetScore(target); setError(problem || ''); setApplied(!problem); }}>
        <div className={styles.target}><label htmlFor="points-to-win">Points to win<input id="points-to-win" type="number" min="1" max="99" step="1" inputMode="numeric" required value={target} disabled={disabled || isMatchOver || !isBasic} onChange={event => {setTarget(event.target.value);setError('');setApplied(false);}} aria-invalid={Boolean(error)} aria-describedby="target-help" /></label>
        <button className={styles.primary} disabled={disabled || isMatchOver || !isBasic || Number(target) === state?.targetScore}>Apply target</button></div>
        <p className={styles.help} id="target-help">{!isBasic ? 'Managed by the court.' : isMatchOver ? 'Start a new game to change the target.' : 'Default: 11 points. Win by 2. During play, choose a target above the highest score.'}</p>
        {error && <p className={styles.error} role="alert">{error}</p>}
        {applied && <p className={styles.success} role="status">Target applied.</p>}
      </form>
    </section>
    {voice && <section className={styles.section}><h3>Voice preferences</h3>
      <div className={styles.names}>
        <label>Microphone mode<select value={voice.micModeSetting} disabled={disabled} onChange={event => voice.setMicModeSetting(event.target.value)}><option value="auto">Automatic</option><option value="headset">Headset</option><option value="open_mic">Open microphone</option></select></label>
        <label>Spoken score readback<select value={voice.ttsEnabled ? 'on' : 'off'} disabled={disabled} onChange={event => voice.setTtsEnabled(event.target.value === 'on')}><option value="off">Off</option><option value="on">On</option></select></label>
      </div>
      <p className={styles.help}>Use “point won” for the serving team, “fault” for a lost serve, and “undo score” to correct a call. Say “time out” to pause and “time in” to resume. Commands are blocked while a dialog is open.</p>
      <button disabled={disabled || isMatchOver || !voice.supported} onClick={() => {onClose();voice.toggle();}}>{voice.active ? 'Stop voice scoring' : 'Start voice scoring'}</button>
      {!voice.supported && <p className={styles.help}>Voice input is not supported in this browser.</p>}
    </section>}
    <section className={styles.section}><h3>Match tools</h3><div className={styles.actions}>
      <button onClick={() => {onClose();onLog();}}><ClipboardList size={18} aria-hidden="true" />Match history</button>
      <button disabled={disabled || !canRedo || isMatchOver} onClick={onRedo}><RotateCw size={18} aria-hidden="true" />Redo last rally</button>
      {onBack && <button onClick={() => {onClose();onBack();}}><ArrowLeft size={18} aria-hidden="true" />Back to scoring modes</button>}
    </div>{paused && <p className={styles.help}>Game paused. Redo restores the rally while keeping the timer paused.</p>}</section>
  </ScoringDialog>;
}
