'use client';

import ScoringEntryForm from '@/components/auth/ScoringEntryForm';
import PikolScoreLogo from '@/components/ui/PikolScoreLogo';

export function AuthShell() {
  return (
    <div className="min-h-screen flex flex-col overflow-x-hidden bg-[#021024] text-[#FFFFFF]">
      {/* 56px PikolScore Top Telemetry Header */}
      <header className="h-[56px] shrink-0 px-4 sm:px-5 border-b border-[#11263C] bg-[#021024] flex items-center justify-between gap-2 sm:gap-3">
        <PikolScoreLogo size="md" />
        <div className="flex items-center gap-2 sm:gap-2.5 text-[11px] font-semibold uppercase tracking-[0.06em] text-[#FFFFFF] whitespace-nowrap shrink-0">
          <span className="h-1.5 w-1.5 rounded-full bg-[#00E5B8] shrink-0" aria-hidden="true" />
          <span>UMPIRE CONSOLE</span>
        </div>
      </header>

      {/* Centered name-only scoring entry */}
      <main className="flex-1 grid grid-cols-1 min-h-[calc(100dvh-56px)]">
        <ScoringEntryForm />
      </main>
    </div>
  );
}

export default AuthShell;
