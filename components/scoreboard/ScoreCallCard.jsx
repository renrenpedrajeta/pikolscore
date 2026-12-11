import { ArrowLeftRight, Flag, Trophy } from 'lucide-react';
import styles from './ScoreCallCard.module.css';

export default function ScoreCallCard({ state, isMatchOver }) {
  const teams = state?.teamNames || ['Team A', 'Team B'];
  const doubles = state?.format !== 'singles';
  const complete = Boolean(isMatchOver || state?.gameOver);
  const sideOut = !complete && Boolean(state?.lastRallyWasSideOut);
  const servingTeam = teams[state?.servingTeam ?? 0];
  const server = state?.serverNumber ?? 2;
  const Icon = complete ? Trophy : sideOut ? ArrowLeftRight : Flag;
  const call = state?.callCompact || (doubles ? '0–0–2' : '0–0');

  return (
    <section className={styles.card} aria-label="Score call">
      <div className={styles.context}>
        <Icon className={styles.icon} size={28} aria-hidden="true" />
        <div className={styles.contextText}>
          <h2>{state?.endedEarly ? 'Ended early' : complete ? 'Game complete' : sideOut ? 'Side out' : 'Serving'}</h2>
          <p className={styles.team}>{complete ? (state?.winnerName ? `${state.winnerName} wins` : 'Game ended') : `${servingTeam} to serve`}</p>
          <p className={styles.detail}>{state?.endedEarly ? 'No winner declared' : complete ? 'Review the result below' : sideOut ? 'No point awarded' : doubles ? (server === 1 ? 'First service turn' : 'Second service turn') : 'Singles service turn'}</p>
        </div>
      </div>
      <div className={styles.readout}>
        <span className={styles.label}>{complete ? 'Final score' : 'Say this'}</span>
        <p className={styles.spoken} aria-live="polite" aria-atomic="true">
          {complete ? (state?.scores || [0, 0]).join('–') : <>{sideOut && <span>Side out. </span>}<span className={styles.numbers}>{call}.</span></>}
        </p>
        <p className={styles.guide}>{complete ? `${teams[0]} · ${teams[1]}` : <>Serving score · Receiving score{doubles && ' · Server number'}</>}</p>
      </div>
    </section>
  );
}
