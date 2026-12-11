'use client';

import ScoringDialog from './ScoringDialog';
import styles from './ScoringDialog.module.css';

export function GameWonModal({ open, winnerName, scores = [0, 0], teamNames = ['Team A', 'Team B'], courtNumber, onConfirm, onUndo, onClose, onBack, canUndo = true, isConfirming = false, errorMessage = '', isDraw = false, isTimeExpired = false, endedEarly = false, confirmLabel, title, detail }) {
  const heading = title || (endedEarly ? 'Game ended early' : isDraw ? 'Match tied' : `${winnerName || 'Team'} wins!`);
  return <ScoringDialog open={open} onDismiss={onClose} busy={isConfirming} title={heading} titleId="victory-modal-title"
    description={endedEarly ? 'No winner declared. Your score is kept for review.' : `Match complete${courtNumber ? ` · Court ${courtNumber}` : ''}${isTimeExpired ? ' · Time expired' : ''}`}
    footer={<>
      {onBack && <button disabled={isConfirming} onClick={onBack}>Scoring modes</button>}
      <button className={styles.primary} disabled={isConfirming} onClick={onConfirm}>{isConfirming ? 'Confirming…' : errorMessage ? 'Retry confirmation' : confirmLabel || 'Confirm result'}</button>
    </>}>
    <div className={styles.resultScores}>
      {teamNames.map((name, index) => <div key={index}><strong>{name}</strong><span>{scores[index]}</span></div>)}
    </div>
    <p className={styles.help}>{detail || `Final score: ${scores[0]} – ${scores[1]}`}</p>
    {confirmLabel && <p className={styles.help}>A new game clears this score and rally history. Team names and points to win are kept; Team A serves first by default.</p>}
    {errorMessage && <p role="alert" className={styles.error}>{errorMessage}</p>}
    {canUndo && onUndo && <button disabled={isConfirming} onClick={onUndo}>{endedEarly ? 'Undo early ending' : 'Undo last rally'}</button>}
  </ScoringDialog>;
}
export default GameWonModal;
