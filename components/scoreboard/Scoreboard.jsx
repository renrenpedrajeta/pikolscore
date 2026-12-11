'use client';

import { TV_PAIRING_ENABLED, PLAYER_ENTRY_PATH } from '@/config/features';

import { useState, useEffect, useRef, useCallback } from 'react';
import { useRouter } from 'next/navigation';
import { useScoreboard } from '../../hooks/useScoreboard';
import CleanScoring from './CleanScoring';
import ScoringDialog from './ScoringDialog';
import dialogStyles from './ScoringDialog.module.css';
import { useElapsedTimer } from '../../hooks/useElapsedTimer';
import { formatElapsed } from '../../lib/elapsed-clock';
import { useMatchTimer } from '../../hooks/useMatchTimer';
import { useMatchSync } from '../../hooks/useMatchSync';
import { useVoiceScoring } from '../../hooks/useVoiceScoring';
import MatchLog from './MatchLog';
import { assertSessionSynced, submitMatchResult } from '@/lib/cloud-match-client';
import { outbox } from '@/lib/outbox';
import GameWonModal from './GameWonModal';
import VoiceDebugOverlay from './VoiceDebugOverlay';
import ProjectToScreenModal from './ProjectToScreenModal';
import { VOICE_CONFIG } from '@/config/voice';
import { supabase } from '@/config/supabase';
import { PickleballEngine } from '@/lib/engine';
import { getSynth } from '@/lib/audio';
import {
  resolveAuthenticatedDestination,
  resolveSignedOutDestination,
} from '@/lib/auth-session';
import { pairTvWithCourt, notifyTvCourtClosed } from '@/lib/tv-pairing';

export function Scoreboard() {
  const router = useRouter();
  const [isBasic] = useState(() => typeof window !== 'undefined' && new URLSearchParams(window.location.search).get('mode') === 'basic');
  const [legacyTimer, setLegacyTimer] = useState(() => {
    if (!isBasic || typeof window === 'undefined') return false;
    try {
      const saved = JSON.parse(localStorage.getItem('pikolscore_basic_timer_v1') || 'null');
      return saved && saved.kind !== 'elapsed' && ['running', 'paused', 'expired'].includes(saved.status);
    } catch { return false; }
  });
  const [userId, setUserId] = useState(null);
  const [profile, setProfile] = useState(null);
  const [userEmail, setUserEmail] = useState(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [endError, setEndError] = useState('');
  const [ending, setEnding] = useState(false);
  const [logOpen, setLogOpen] = useState(false);
  const [gameWonModalOpen, setGameWonModalOpen] = useState(false);
  const [isConfirming, setIsConfirming] = useState(false);
  const [confirmError, setConfirmError] = useState('');
  const [resultSaved, setResultSaved] = useState(false);
  const [isTimeExpired, setIsTimeExpired] = useState(false);
  const [projectModalOpen, setProjectModalOpen] = useState(false);
  const [showAbandonModal, setShowAbandonModal] = useState(false);
  const [tvBannerMessage, setTvBannerMessage] = useState('');
  const [rallyToast, setRallyToast] = useState(null);
  const rallyToastTimerRef = useRef(null);
  const pairedTvHandledRef = useRef(false);

  // 1. Detect Viewer / Guest State (isGuest disables officiating controls)
  const [isGuest, setIsGuest] = useState(() => {
    if (typeof window !== 'undefined') {
      const search = new URLSearchParams(window.location.search);
      return search.get('demo') === '1';
    }
    return false;
  });

  const engineRef = useRef(null);
  if (!engineRef.current) {
    engineRef.current = new PickleballEngine({ format: 'doubles' });
  }

  // Cloud sync coordinator hook
  const sync = useMatchSync({
    engineRef,
    isGuest,
    enabled: !isBasic,
  });

  useEffect(() => {
    let isMounted = true;

    async function checkAuthAndProfile() {
      const search =
        typeof window !== 'undefined'
          ? new URLSearchParams(window.location.search)
          : new URLSearchParams();
      const isDemo = search.get('demo') === '1';
      const sessionParam = search.get('session') || null;

      if (isDemo) {
        if (isMounted) setIsGuest(true);
        return;
      }

      try {
        const {
          data: { session },
        } = await supabase.auth.getSession();

        if (!isMounted) return;

        // Signed-out scan or visit without ?demo=1: route through role/portal login preserving ?session
        if (!session?.user) {
          router.replace(resolveSignedOutDestination(sessionParam));
          return;
        }

        const user = session.user;
        setUserId(user.id);
        setUserEmail(user.email || null);

        const { data } = await supabase
          .from('profiles')
          .select('*')
          .eq('id', user.id)
          .maybeSingle();

        if (!isMounted) return;

        if (data) {
          setProfile(data);

          if (data.role === 'player') {
            // Player accounts cannot officiate; use the enabled account entry point.
            router.replace(PLAYER_ENTRY_PATH);
            return;
          }
        }

        // Signed-in Umpire visiting bare /pikolscore without ?session=<id>: run Smart Resume
        if (!sessionParam && !isBasic) {
          const dest = await resolveAuthenticatedDestination(supabase, user.id);
          if (isMounted) router.replace(dest);
          return;
        }

        setIsGuest(false);
      } catch {
        // Fallback to viewer mode if offline
        if (isMounted) setIsGuest(true);
      }
    }

    checkAuthAndProfile();

    return () => {
      isMounted = false;
    };
  }, [router, isBasic]);

  // If a signed-in umpire scans a match owned by a different umpire, switch to read-only viewer mode
  useEffect(() => {
    if (
      userId &&
      profile?.role !== 'player' &&
      sync?.serverSession?.umpire_id &&
      sync.serverSession.umpire_id !== userId
    ) {
      setIsGuest(true);
    }
  }, [userId, profile?.role, sync?.serverSession?.umpire_id]);

  const isOwningUmpire = Boolean(
    userId &&
      sync?.serverSession?.umpire_id &&
      sync.serverSession.umpire_id === userId
  );

  // Auto-pair TV if officiating umpire scanned TV QR (?tv=<tvId>) while in active match
  useEffect(() => {
    if (!TV_PAIRING_ENABLED) return;
    if (typeof window === 'undefined' || !isOwningUmpire || !sync?.serverSession?.id || pairedTvHandledRef.current) {
      return;
    }
    const params = new URLSearchParams(window.location.search);
    const scannedTv = params.get('tv');
    if (!scannedTv) return;

    pairedTvHandledRef.current = true;
    const courtNum =
      Number(
        sync.serverSession.court_number ||
          sync.serverSession.player_names?.courtNumber
      ) || 1;

    pairTvWithCourt({
      tvId: scannedTv,
      courtNumber: courtNum,
      sessionId: sync.serverSession.id,
    })
      .then(() => {
        setTvBannerMessage(`Connected Courtside TV Screen to Court ${courtNum}!`);
        const url = new URL(window.location.href);
        url.searchParams.delete('tv');
        window.history.replaceState({}, '', url.pathname + url.search);
      })
      .catch((err) => {
        console.warn('[Scoreboard] Failed to pair TV:', err);
      });
  }, [isOwningUmpire, sync?.serverSession]);

  const showRallyToast = useCallback((message) => {
    if (!message) return;
    if (rallyToastTimerRef.current) {
      clearTimeout(rallyToastTimerRef.current);
    }
    setRallyToast({ message, id: Date.now() });
    rallyToastTimerRef.current = setTimeout(() => {
      setRallyToast(null);
      rallyToastTimerRef.current = null;
    }, 4000);
  }, []);

  const clearRallyToast = useCallback(() => {
    if (rallyToastTimerRef.current) {
      clearTimeout(rallyToastTimerRef.current);
      rallyToastTimerRef.current = null;
    }
    setRallyToast(null);
  }, []);

  useEffect(() => {
    return () => {
      if (rallyToastTimerRef.current) {
        clearTimeout(rallyToastTimerRef.current);
      }
    };
  }, []);

  const handleTimerExpireRef = useRef(null);
  const isTransitioningMatchRef = useRef(false);

  const countdown = useMatchTimer({
    enabled: !isBasic || legacyTimer,
    storageKey: isBasic ? 'pikolscore_basic_timer_v1' : 'pikolscore_timer_v2',
    onExpire: () => handleTimerExpireRef.current?.(),
    sync,
  });

  const stopwatch = useElapsedTimer({ enabled: isBasic && !legacyTimer, storageKey: 'pikolscore_basic_timer_v1' });
  const timer = isBasic && !legacyTimer ? stopwatch : countdown;

  const handleCloseLog = useCallback(() => {
    setLogOpen(false);
  }, []);

  const handleCloseGameWon = useCallback(() => {
    if (isConfirming) return;
    setGameWonModalOpen(false);
  }, [isConfirming]);

  const handleEscape = useCallback(() => {
    if (showAbandonModal) {
      setShowAbandonModal(false);
    } else if (gameWonModalOpen && !isConfirming) {
      setGameWonModalOpen(false);
    } else if (logOpen) {
      setLogOpen(false);
    }
  }, [showAbandonModal, gameWonModalOpen, isConfirming, logOpen]);

  const {
    state,
    canUndo,
    canRedo,
    log,
    point,
    fault,
    undo,
    redo,
    timeExpired,
    reset,
    endEarly,
    saveStatus,
    restoreError,
    recoveryNotice,
    retrySave,
    setTeamName,
    setTargetScore,
    setStartingTeam,
  } = useScoreboard({
    keyboardShortcuts: false,
    storageKey: isBasic ? 'pikolscore_basic_v1' : 'pikolscore_v3',
    elapsedSeconds: timer.elapsedSeconds,
    onEscape: handleEscape,
    isGuest,
    sync,
    engineRef,
  });

  useEffect(() => {
    if (isBasic && (restoreError || recoveryNotice)) timer.pause();
  }, [isBasic, restoreError, recoveryNotice]);

  // Handler for when match countdown timer reaches 00:00
  handleTimerExpireRef.current = () => {
    if (state?.gameOver || isTransitioningMatchRef.current) return;
    setIsTimeExpired(true);
    const res = timeExpired?.();
    if (res?.isDraw) {
      // Time-up buzzer already played by useMatchTimer
    } else {
      setTimeout(() => {
        getSynth()?.gameWon();
      }, 500);
    }
  };

  // Automatically trigger match end when timer reaches 0 or hydrates as expired
  useEffect(() => {
    if (
      (timer.status === 'expired' || timer.remainingSeconds === 0) &&
      timer.status !== 'idle' &&
      !state?.gameOver &&
      !isTransitioningMatchRef.current
    ) {
      handleTimerExpireRef.current?.();
    }
  }, [timer.status, timer.remainingSeconds, state?.gameOver]);

  // Automatically pause timer and open GameWonModal when a team wins or time expires
  useEffect(() => {
    if (state?.gameOver) {
      timer.pause();
      if (!isGuest) {
        setGameWonModalOpen(true);
      }
    } else {
      setGameWonModalOpen(false);
    }
  }, [state?.gameOver, isGuest]); // eslint-disable-line react-hooks/exhaustive-deps

  // If an authenticated umpire visits /pikolscore without a valid session, redirect to /modes
  useEffect(() => {
    if (
      sync?.isEnabled &&
      !isGuest &&
      !sync?.isLoadingSession &&
      !sync?.sessionId &&
      !isTransitioningMatchRef.current
    ) {
      router.replace('/modes');
    }
  }, [sync?.isEnabled, isGuest, sync?.isLoadingSession, sync?.sessionId, router]);

  // Score & control guards
  const isMatchOver = Boolean(
    state?.gameOver || timer.status === 'expired' || timer.remainingSeconds === 0
  );

  // While officiating an active match, trap browser back button so umpire stays on scoreboard
  useEffect(() => {
    if (!isOwningUmpire || isMatchOver) return;

    window.history.pushState({ page: 'scoreboard' }, '', window.location.href);

    const handlePopState = () => {
      window.history.pushState({ page: 'scoreboard' }, '', window.location.href);
    };

    window.addEventListener('popstate', handlePopState);
    return () => {
      window.removeEventListener('popstate', handlePopState);
    };
  }, [isOwningUmpire, isMatchOver]);

  const handleConfirmMatch = useCallback(async () => {
    if (isGuest || isConfirming || isTransitioningMatchRef.current) return;
    if (isBasic) {
      reset();
      timer.reset();
      setLegacyTimer(false);
      setIsTimeExpired(false);
      setGameWonModalOpen(false);
      clearRallyToast();
      return;
    }
    isTransitioningMatchRef.current = true;
    setIsConfirming(true);
    setConfirmError('');
    clearRallyToast();

    const closingSessionId = sync?.sessionId || null;
    const courtNum =
      Number(
        sync?.serverSession?.court_number ||
          sync?.serverSession?.player_names?.courtNumber ||
          state?.playerNames?.courtNumber
      ) || null;
    const pairedTvIds = Array.isArray(sync?.serverSession?.player_names?.pairedTvIds)
      ? sync.serverSession.player_names.pairedTvIds
      : [];

    const clientSnapshot = {
      sessionId: closingSessionId,
      courtNumber: courtNum,
      format: state?.format || 'doubles',
      scores: state?.scores || [0, 0],
      winner:
        state?.winner !== null && state?.winner !== undefined
          ? state.winner
          : (state?.scores?.[0] ?? 0) > (state?.scores?.[1] ?? 0)
          ? 0
          : (state?.scores?.[1] ?? 0) > (state?.scores?.[0] ?? 0)
          ? 1
          : null,
      isDraw: Boolean(state?.isDraw),
      isTimeExpired: Boolean(isTimeExpired || timer.status === 'expired'),
      teamKeys: state?.teamKeys || ['omega', 'alpha'],
      teamNames: state?.teamNames || ['Team A', 'Team B'],
      playerNames:
        sync?.serverSession?.player_names ||
        state?.playerNames ||
        null,
      umpireId: userId || sync?.serverSession?.umpire_id || null,
      umpireName:
        profile?.full_name ||
        sync?.serverSession?.player_names?.umpireName ||
        userEmail ||
        null,
      elapsedSeconds: timer.elapsedSeconds || 0,
      log: log || [],
      legacyLog: sync?.legacyLog || [],
    };

    try {
      const {
        data: { session: authSession },
      } = await supabase.auth.getSession();
      const token = authSession?.access_token || '';

      if (!sync?.isEnabled || !closingSessionId) throw new Error('No active cloud match to confirm.');
      assertSessionSynced(outbox, closingSessionId);
      await submitMatchResult(token, { sessionId: closingSessionId, courtNumber: courtNum, clientSnapshot });
      setResultSaved(true);
      await sync.closeSession('completed');
      await notifyTvCourtClosed({ courtNumber: courtNum, sessionId: closingSessionId, reason: 'completed', pairedTvIds }).catch(() => {});
      setGameWonModalOpen(false);
      router.push('/modes');
    } catch (err) {
      if (err.resultSaved) setResultSaved(true);
      setConfirmError(err.message || 'Unable to save the result. Please retry.');
      setGameWonModalOpen(true);
    } finally {
      setIsConfirming(false);
      isTransitioningMatchRef.current = false;
    }
  }, [
    isBasic,
    reset,
    timer.reset,
    isGuest,
    isConfirming,
    clearRallyToast,
    sync,
    state,
    isTimeExpired,
    timer.status,
    timer.remainingSeconds,
    timer.elapsedSeconds,
    userId,
    profile,
    userEmail,
    log,
    router,
  ]);

  const handleAbandon = useCallback(async () => {
    if (ending || isGuest) return;
    setEndError('');

    if (isBasic && !isGuest) {
      endEarly();
      timer.pause();
      clearRallyToast();
      setShowAbandonModal(false);
      setGameWonModalOpen(true);
      return;
    }
    if (isGuest || !sync?.sessionId) return;
    const closingSessionId = sync.sessionId;
    const courtNum =
      Number(
        sync?.serverSession?.court_number ||
          sync?.serverSession?.player_names?.courtNumber
      ) || null;
    const pairedTvIds = Array.isArray(sync?.serverSession?.player_names?.pairedTvIds)
      ? sync.serverSession.player_names.pairedTvIds
      : [];

    setEnding(true);
    try {
      await sync.closeSession('abandoned');
      await notifyTvCourtClosed({
        courtNumber: courtNum,
        sessionId: closingSessionId,
        reason: 'abandoned',
        pairedTvIds,
      }).catch(() => {});
      setShowAbandonModal(false);
      router.replace('/modes');
    } catch (err) {
      console.error('Failed to abandon match:', err);
      setEndError(err.message || 'Unable to end the game. Check your connection and try again.');
    } finally {
      setEnding(false);
    }
  }, [ending, isBasic, endEarly, timer.pause, clearRallyToast, isGuest, sync, router]);

  const handleUndoWinningPoint = useCallback(() => {
    if (isGuest || settingsOpen || logOpen || showAbandonModal) return;
    clearRallyToast();
    if (engineRef.current?.gameOver) timer.pause();
    undo();
    setGameWonModalOpen(false);
  }, [isGuest, settingsOpen, logOpen, showAbandonModal, undo, clearRallyToast, timer.pause]);

  const handlePoint = useCallback(
    (reason = null) => {
      if (restoreError || isGuest || !userId || isMatchOver || gameWonModalOpen || showAbandonModal || settingsOpen || logOpen || timer.status === 'paused') return;
      const currentServingIdx = engineRef.current?.servingTeam ?? 0;
      const currentTeamNames = engineRef.current?.teamNames || ['Team A', 'Team B'];
      const scoringTeamName = currentTeamNames[currentServingIdx] || 'Serving team';

      point(reason);
      showRallyToast(`Point to ${scoringTeamName}`);

      if (!engineRef.current?.gameOver) {
        if (timer.status === 'idle') {
          timer.start();
        } else if (timer.status === 'paused') {
          timer.resume();
        }
      }
    },
    [restoreError, isGuest, userId, isMatchOver, gameWonModalOpen, showAbandonModal, settingsOpen, logOpen, timer, point, showRallyToast]
  );

  const handleFault = useCallback(
    (reason = null) => {
      if (restoreError || isGuest || !userId || isMatchOver || gameWonModalOpen || showAbandonModal || settingsOpen || logOpen || timer.status === 'paused') return;
      const res = fault(reason);
      const currentTeamNames = engineRef.current?.teamNames || ['Team A', 'Team B'];
      if (res?.event === 'secondServer') {
        showRallyToast('No point awarded · server 2 is up');
      } else if (res?.event === 'sideOut') {
        const nextTeamName =
          currentTeamNames[res.servingTeam ?? engineRef.current?.servingTeam ?? 0] ||
          'Other team';
        showRallyToast(`SIDE OUT — ${nextTeamName} to serve · No point awarded`);
      }

      if (!engineRef.current?.gameOver) {
        if (timer.status === 'idle') {
          timer.start();
        } else if (timer.status === 'paused') {
          timer.resume();
        }
      }
    },
    [restoreError, isGuest, userId, isMatchOver, gameWonModalOpen, showAbandonModal, settingsOpen, logOpen, timer, fault, showRallyToast]
  );

  const handleUndo = useCallback(() => {
    if (isGuest) return;
    clearRallyToast();
    undo();
  }, [isGuest, settingsOpen, logOpen, showAbandonModal, undo, clearRallyToast, timer.pause]);

  const handleRedo = useCallback(() => {
    if (restoreError || isGuest || !userId || isMatchOver || gameWonModalOpen || showAbandonModal || logOpen) return;
    setSettingsOpen(false);
    clearRallyToast();
    redo();
  }, [restoreError, isGuest, userId, isMatchOver, gameWonModalOpen, showAbandonModal, logOpen, redo, clearRallyToast]);

  const handleToggleTimer = useCallback(() => {
    if (isGuest) return;
    if (timer.status === 'expired' || timer.remainingSeconds === 0) {
      setGameWonModalOpen(true);
    } else {
      timer.toggle();
    }
  }, [isGuest, timer]);

  const effectiveTimeExpired = Boolean(
    isTimeExpired ||
      timer.status === 'expired' ||
      (timer.status !== 'idle' && timer.remainingSeconds === 0)
  );

  const voice = useVoiceScoring({
    game: {
      interactionLocked: restoreError || settingsOpen || logOpen || showAbandonModal,
      isGuest,
      isTimeExpired: effectiveTimeExpired,
      timerStatus: timer.status,
      gameOver: Boolean(state?.gameOver),
      canUndo: Boolean(canUndo),
      sessionId: sync?.sessionId ?? null,
      format: state?.format || 'doubles',
      serverNumber: state?.serverNumber ?? (state?.format === 'doubles' ? 2 : 1),
      callout: state?.callCompact || '',
      liveAnnouncement: state?.liveAnnouncement || '',
    },
    onPoint: handlePoint,
    onFault: handleFault,
    onSecondServe: handleFault,
    onSideOut: handleFault,
    onUndo: handleUndoWinningPoint,
    onPauseTimer: () => { if (!settingsOpen && !logOpen && !showAbandonModal && !gameWonModalOpen) timer.pause(); },
    onResumeTimer: () => { if (!settingsOpen && !logOpen && !showAbandonModal && !gameWonModalOpen) timer.resume(); },
  });

  const teamKeys = state?.teamKeys || ['omega', 'alpha'];
  const teamNames = state?.teamNames || ['Team A', 'Team B'];
  const scores = state?.scores || [0, 0];
  const servingTeam = state?.servingTeam ?? 0;
  const servingTeamName = state?.servingTeamName || teamNames[servingTeam];
  const serverNumber = state?.serverNumber ?? 2;
  const winnerIdx =
    state?.winner !== null && state?.winner !== undefined
      ? state.winner
      : isMatchOver
      ? scores[0] > scores[1]
        ? 0
        : scores[1] > scores[0]
        ? 1
        : null
      : null;

  const resolvedCourtNumber =
    Number(
      sync?.serverSession?.court_number ||
        sync?.serverSession?.player_names?.courtNumber ||
        state?.playerNames?.courtNumber
    ) || null;

  const liveAnnouncement =
    state?.liveAnnouncement ||
    `${servingTeamName} serving. ${scores[servingTeam]}, ${scores[1 - servingTeam]}, ${serverNumber}.`;

  return (
    <div className="scoring-light">
      <div inert={logOpen || gameWonModalOpen || showAbandonModal || undefined}>
      <CleanScoring
        voice={voice}
        settingsOpen={settingsOpen} onSettingsChange={setSettingsOpen}
        state={state} timer={timer} engine={engineRef.current}
        disabled={restoreError || isGuest || !userId || sync?.isLoadingSession && sync?.isEnabled || gameWonModalOpen || showAbandonModal}
        recoveryNotice={recoveryNotice}
        restoreError={restoreError}
        onRetrySave={() => { retrySave(); timer.retrySave?.(); }}
        onResetRecovery={() => { reset(); timer.reset(); setLegacyTimer(false); }}
        sync={sync} saveStatus={saveStatus} courtNumber={resolvedCourtNumber}
        isBasic={isBasic} isMatchOver={isMatchOver} canUndo={canUndo && !effectiveTimeExpired} canRedo={canRedo}
        onRally={(team, revision) => {
          if (engineRef.current.log.length !== revision) return;
          team === engineRef.current.servingTeam ? handlePoint() : handleFault();
        }}
        onUndo={() => { if (state?.gameOver) timer.pause(); handleUndoWinningPoint(); }}
        onRedo={handleRedo} onLog={() => setLogOpen(true)}
        onEnd={() => { setEndError(''); setShowAbandonModal(true); }}
        onSummary={() => setGameWonModalOpen(true)}
        onBack={isBasic ? () => { if (timer.status === 'running') timer.pause(); router.push('/modes'); } : undefined}
        onStartingTeam={team => {
          if (!isBasic || isGuest || !userId || isMatchOver) return;
          setStartingTeam(team, timer.status);
        }}
        onTargetScore={setTargetScore}
        onTeamName={setTeamName} message={rallyToast?.message} duration={formatElapsed(timer.elapsedSeconds)}
      />
      </div>
      <div>
        <MatchLog
          open={logOpen}
          entries={log}
          legacyEntries={sync?.legacyLog || []}
          format={state?.format || 'doubles'}
          teamNames={teamNames}
          playerNames={state?.playerNames}
          onClose={handleCloseLog}
          inert={gameWonModalOpen || showAbandonModal || undefined}
          voiceMicMode={voice.micMode}
          voiceMicModeSetting={voice.micModeSetting}
          onSetMicModeSetting={voice.setMicModeSetting}
          voiceTtsEnabled={voice.ttsEnabled}
          onSetTtsEnabled={voice.setTtsEnabled}
        />

        {VOICE_CONFIG.debugOverlay && voice.active && (
          <VoiceDebugOverlay heard={voice.heard} />
        )}

        <GameWonModal
          open={gameWonModalOpen}
          endedEarly={state?.endedEarly}
          confirmLabel={isBasic ? 'Start new game' : undefined}
          onBack={isBasic ? () => router.push('/modes') : undefined}
          winnerName={state?.winnerName}
          scores={scores}
          teamNames={teamNames}
          courtNumber={resolvedCourtNumber}
          detail={`Duration ${formatElapsed(timer.elapsedSeconds)}`}
          canUndo={canUndo && !isTimeExpired && !resultSaved && sync?.serverSession?.status !== 'completed'}
          errorMessage={confirmError}
          isConfirming={isConfirming}
          isDraw={Boolean(state?.isDraw)}
          isTimeExpired={isTimeExpired || timer.status === 'expired'}
          onConfirm={handleConfirmMatch}
          onUndo={handleUndoWinningPoint}
          onClose={handleCloseGameWon}
        />
      </div>

      {/* 5b. Project to Screen Modal (Available during active match) */}
      {TV_PAIRING_ENABLED && isOwningUmpire && sync?.serverSession && (
        <ProjectToScreenModal
          isOpen={projectModalOpen}
          onClose={() => setProjectModalOpen(false)}
          courtNumber={resolvedCourtNumber || 1}
          sessionId={sync.serverSession.id}
          onPaired={(cNum, updated) => {
            if (updated) {
              sync.refetchAndRehydrate(updated);
            }
            setTvBannerMessage(`Connected Courtside TV Screen to Court ${cNum}!`);
          }}
        />
      )}

      <ScoringDialog open={showAbandonModal} onDismiss={() => setShowAbandonModal(false)} busy={ending}
        title="End this game early?" titleId="end-game-title"
        description="This ends the game without declaring a winner."
        footer={<><button data-initial-focus="true" disabled={ending} className={dialogStyles.cancel} onClick={() => setShowAbandonModal(false)}>Keep scoring</button><button disabled={ending} className={dialogStyles.danger} onClick={handleAbandon}>{ending ? 'Ending…' : 'End game'}</button></>}>
        <div className={dialogStyles.summary}><p><strong>{teamNames[0]}</strong> {scores[0]} — {scores[1]} <strong>{teamNames[1]}</strong></p><p>Elapsed time: {formatElapsed(timer.elapsedSeconds)}</p></div>
        <p className={dialogStyles.help}>{isBasic ? 'Your score and elapsed time will be kept for review. No winner will be declared. You can undo the early ending from the result screen.' : 'Players will be removed and this court released for a new match. This cannot be undone.'}</p>
        {endError && <p role="alert" className={dialogStyles.error}>{endError}</p>}
      </ScoringDialog>

    </div>
  );
}

export default Scoreboard;
