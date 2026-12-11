'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { changeClock, elapsedMilliseconds, formatElapsed } from '@/lib/elapsed-clock';

export function useElapsedTimer({ enabled, storageKey }) {
  const clock = useRef({ status: 'idle', accumulatedMs: 0, startedAt: null });
  const [view, setView] = useState({ status: 'idle', elapsedSeconds: 0 });
  const [saveStatus, setSaveStatus] = useState('ready');
  const [recoveryNotice, setRecoveryNotice] = useState('');
  const publish = useCallback(() => setView({ status: clock.current.status, elapsedSeconds: Math.floor(elapsedMilliseconds(clock.current) / 1000) }), []);
  useEffect(() => {
    if (!enabled) return;
    try {
      const saved = JSON.parse(localStorage.getItem(storageKey) || 'null');
      if (saved?.kind === 'elapsed' && Number.isFinite(saved.accumulatedMs) && saved.accumulatedMs >= 0 && ['idle', 'running', 'paused'].includes(saved.status) && (saved.status !== 'running' || Number.isFinite(saved.startedAt))) {
        clock.current = saved;
        setSaveStatus('saved');
      } else if (saved?.kind !== 'elapsed' && saved?.status === 'idle') {
        clock.current = { status: 'idle', accumulatedMs: 0, startedAt: null };
      } else if (saved) { throw new Error('Invalid timer'); }
    } catch { clock.current = { status: 'paused', accumulatedMs: 0, startedAt: null }; setSaveStatus('error'); setRecoveryNotice('The saved timer could not be restored. The game is paused and elapsed time starts from zero; the score is unchanged.'); }
    publish();
    const id = setInterval(publish, 250);
    return () => clearInterval(id);
  }, [enabled, storageKey, publish]);
  const act = useCallback(action => {
    if (!enabled) return;
    if (action === 'reset') setRecoveryNotice('');
    clock.current = changeClock(clock.current, action);
    try {
      localStorage.setItem(storageKey, JSON.stringify({ ...clock.current, kind: 'elapsed' }));
      setSaveStatus('saved');
    } catch { setSaveStatus('error'); setRecoveryNotice('The saved timer could not be restored. The game is paused and elapsed time starts from zero; the score is unchanged.'); }
    publish();
  }, [enabled, storageKey, publish]);
  const start = useCallback(() => act('start'), [act]);
  const pause = useCallback(() => act('pause'), [act]);
  const reset = useCallback(() => act('reset'), [act]);
  const toggle = useCallback(() => act(clock.current.status === 'running' ? 'pause' : 'start'), [act]);
  const retrySave = useCallback(() => {
    try { localStorage.setItem(storageKey, JSON.stringify({ ...clock.current, kind: 'elapsed' })); setSaveStatus('saved'); } catch { setSaveStatus('error'); }
  }, [storageKey]);
  return { ...view, saveStatus, recoveryNotice, retrySave, start, resume: start, pause, reset, toggle, remainingSeconds: Infinity, formattedTime: formatElapsed(view.elapsedSeconds), isElapsed: true };
}
