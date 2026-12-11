'use client';

import { useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { ArrowRight, Loader2 } from 'lucide-react';
import { supabase } from '@/config/supabase';
import { resolveAuthenticatedDestination } from '@/lib/auth-session';
import { startScoringSession } from '@/lib/scoring-entry';

function entryTarget() {
  const params = new URLSearchParams(window.location.search);
  return { sessionId: params.get('session'), courtNumber: params.get('court'), tvId: params.get('tv') };
}

export default function ScoringEntryForm() {
  const router = useRouter();
  const [name, setName] = useState('');
  const [checking, setChecking] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const submitting = useRef(false);

  useEffect(() => {
    let mounted = true;
    async function resume() {
      try {
        const { data, error: sessionError } = await supabase.auth.getSession();
        if (sessionError) throw sessionError;
        if (data.session) {
          const { data: profile, error: profileError } = await supabase.from('profiles')
            .select('role').eq('id', data.session.user.id).single();
          if (profileError) throw profileError;
          if (profile.role === 'referee') {
            const destination = await resolveAuthenticatedDestination(supabase, data.session.user.id, entryTarget());
            if (mounted) router.replace(destination);
            return;
          }
          const { error: signOutError } = await supabase.auth.signOut({ scope: 'local' });
          if (signOutError) throw signOutError;
        }
      } catch {
        if (mounted) setError('Unable to restore your session. Check your connection and try again.');
      } finally {
        if (mounted) setChecking(false);
      }
    }
    resume();
    return () => { mounted = false; };
  }, [router]);

  async function submit(event) {
    event.preventDefault();
    if (submitting.current) return;
    submitting.current = true;
    setBusy(true);
    setError('');
    try {
      const session = await startScoringSession(supabase, name);
      router.replace(await resolveAuthenticatedDestination(supabase, session.user.id, entryTarget()));
    } catch (err) {
      setError(err.code === 'anonymous_provider_disabled'
        ? 'Name-only scoring is not enabled yet. Please enable anonymous sign-ins in Supabase.'
        : err.message || 'Unable to start scoring. Please try again.');
    } finally {
      submitting.current = false;
      setBusy(false);
    }
  }

  return (
    <section className="flex items-center justify-center px-6 py-12 sm:px-10">
      <div className="w-full max-w-[440px]">
        <p className="text-[#00E5B8] text-[12px] font-bold tracking-[0.16em] uppercase mb-3">Courtside scoring</p>
        <h1 className="dv-display text-[44px] sm:text-[56px] leading-[1.05] text-white mb-4">READY TO CALL<br />THE GAME?</h1>
        <p className="text-[#B0C4D8] text-[16px] mb-8">Enter your name to get started.</p>
        <form onSubmit={submit} className="flex flex-col gap-3">
          <label htmlFor="scorer-name" className="text-[14px] font-semibold text-white">Your Name</label>
          <input id="scorer-name" name="name" autoComplete="name" required maxLength={80}
            value={name} onChange={(event) => setName(event.target.value)} disabled={busy || checking}
            placeholder="Enter your name" aria-describedby={error ? 'scoring-entry-error' : undefined}
            className="w-full h-[54px] rounded-[12px] border border-[#24425E] bg-[#07192B] px-4 text-white placeholder:text-[#6C87A3] focus:outline-none focus:border-[#00E5B8] disabled:opacity-50" />
          <p className="text-[13px] text-[#B0C4D8]">No email, password, or registration required.</p>
          {error && <p id="scoring-entry-error" role="alert" className="text-[14px] text-[#F47067]">{error}</p>}
          <button type="submit" disabled={checking || busy || !name.trim()}
            className="mt-3 min-h-[54px] w-full rounded-[12px] bg-[#00E5B8] text-[#031B28] font-bold text-[16px] inline-flex items-center justify-center gap-2 enabled:hover:bg-[#05DFB4] disabled:opacity-45 disabled:cursor-not-allowed">
            {checking || busy ? <Loader2 size={18} className="animate-spin" /> : <ArrowRight size={18} />}
            {checking ? 'Restoring session...' : busy ? 'Starting...' : 'Start scoring'}
          </button>
        </form>
        <p className="text-[12px] text-[#6C87A3] mt-6 text-center">Choose a mode · Pick the serving team · Start scoring</p>
      </div>
    </section>
  );
}
