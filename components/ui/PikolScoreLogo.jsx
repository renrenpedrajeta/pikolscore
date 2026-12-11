import styles from './PikolScoreLogo.module.css';

/** Official supplied artwork, shared by entry screens, headers and scoreboards. */
export function PikolScoreLogo({ size = 'md', variant = 'dark', className = '' }) {
  return (
    <span className={`${styles.logo} ${styles[size] || styles.md} ${variant === 'light' ? styles.light : ''} ${className}`}>
      <img src="/brand/pikolscore-official.png" alt="PikolScore" width="2172" height="724" className={styles.image} draggable={false} />
    </span>
  );
}

export default PikolScoreLogo;
