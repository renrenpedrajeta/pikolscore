# Standalone release checklist

Scope: Basic Scoring. Wrenque end-to-end integration is excluded.

## Completed locally on 2026-12-09

- Legacy /matches now redirects to /modes, including old court query links.
- Entry copy and active navigation use the scoring-mode flow.
- Starting team, service transitions, target validation and win-by-two tested.
- Early ending retains scores, declares no winner, supports undo and survives refresh.
- New game resets score/timer/history while retaining names and target.
- Redo works from settings and preserves a paused clock; winning redo opens results.
- Score recovery validates snapshots and histories, falls back to a previous save, and reports unrecoverable data or write failures.
- Result dialog uses native modal focus containment and scrollable content.
- Phone portrait/landscape and tablet layouts inspected in browser viewport emulation.
- Development and production assets use different output directories.

## Release gates that require a real device or deployment

- Test microphone permission allow/deny, spoken commands and readback on the actual phone/tablet and headset, including court noise. Automated parser checks do not validate physical speech recognition.
- Verify touch controls, orientation changes and keyboard behavior on physical iOS/Android devices. Viewport emulation is not an OS/device test.
- Select the hosting project and public domain; configure HTTPS and environment variables, then smoke-test the deployed site. No public deployment was performed in this work.
- Test real network loss/reconnection and browser termination on the target devices. Basic Scoring does not guarantee offline reload or sign-in.

## Manual smoke test (use a disposable game)

1. Enter a test name. Open Basic Scoring, select Team B and verify 0-0-2.
2. Give B a rally: score 0-1. Give A a rally: no point, side out, A server 1.
3. Pause, undo, then use Settings > Redo. Score and serve return; timer stays paused.
4. Set target to 2, resume, and give A three rallies. At 2-1 play continues; at 3-1 A wins.
5. Undo the win, redo it, refresh, and review the result. Start new game; verify 0-0-2 and an idle timer.
6. End an unfinished tied and an unfinished unequal game: neither declares a winner. Refresh and undo early ending.
7. Return to modes, reopen scoring, and verify names, target and game restore. Visit /matches?court=1 and confirm mode selection.
8. Open settings, results and history on phone portrait/landscape; use Tab and Escape to check focus and dismissal.

For corrupted-storage and quota-failure checks use `npm test`, which injects storage failures into the persistence layer without modifying a real browser game. The browser run uses the isolated 127.0.0.1 origin and a Release QA identity.
