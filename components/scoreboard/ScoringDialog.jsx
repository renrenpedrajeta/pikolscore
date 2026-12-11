'use client';

import { useEffect, useRef } from 'react';
import { X } from 'lucide-react';
import styles from './ScoringDialog.module.css';

export default function ScoringDialog({ open, onDismiss, title, description, children, footer, titleId, busy = false }) {
  const ref = useRef(null);
  useEffect(() => {
    const dialog = ref.current;
    if (!open || !dialog) return;
    const previous = document.activeElement;
    const overflow = document.body.style.overflow;
    dialog.showModal();
    const body = dialog.querySelector(`[data-dialog-body]`);
    if (body) body.scrollTop = 0;
    dialog.querySelector('[data-initial-focus="true"]')?.focus();
    document.body.style.overflow = 'hidden';
    return () => {
      dialog.close();
      document.body.style.overflow = overflow;
      if (previous?.isConnected) previous.focus();
    };
  }, [open]);
  return <dialog ref={ref} className={styles.dialog} aria-labelledby={titleId} aria-describedby={`${titleId}-description`}
    onCancel={event => { event.preventDefault(); if (!busy) onDismiss(); }}>
    <header className={styles.header}>
      <div><span className={styles.eyebrow}>PIKOLSCORE</span><h2 id={titleId}>{title}</h2><p id={`${titleId}-description`}>{description}</p></div>
      <button type="button" className={styles.close} aria-label={`Close ${title.toLowerCase()}`} onClick={onDismiss} disabled={busy}><X size={21} aria-hidden="true" /></button>
    </header>
    <div className={styles.body} data-dialog-body>{children}</div>
    {footer && <footer className={styles.footer}>{footer}</footer>}
  </dialog>;
}
