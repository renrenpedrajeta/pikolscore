export function elapsedMilliseconds(clock, now = Date.now()) {
  return Math.max(0, clock.accumulatedMs + (clock.status === 'running' ? Math.max(0, now - clock.startedAt) : 0));
}

export function changeClock(clock, action, now = Date.now()) {
  if (action === 'reset') return { status: 'idle', accumulatedMs: 0, startedAt: null };
  if (action === 'pause') return { status: 'paused', accumulatedMs: elapsedMilliseconds(clock, now), startedAt: null };
  if (clock.status === 'running') return clock;
  return { ...clock, status: 'running', startedAt: now };
}

export function formatElapsed(seconds) {
  const value = Math.max(0, Math.floor(seconds));
  const parts = [Math.floor(value / 60) % 60, value % 60];
  if (value >= 3600) parts.unshift(Math.floor(value / 3600));
  return parts.map(n => String(n).padStart(2, '0')).join(':');
}
