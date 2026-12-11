'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { ArrowRight, Building2, QrCode, Trophy } from 'lucide-react';
import { supabase } from '@/config/supabase';
import Header from '@/components/layout/Header';
import AmbientCourtMotif from '@/components/ui/AmbientCourtMotif';

export default function ScoringModesPage() {
  const router = useRouter();
  const [profile, setProfile] = useState(null);
  const [ready, setReady] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    async function load() {
      try {
        const { data: { session }, error: sessionError } = await supabase.auth.getSession();
        if (sessionError) throw sessionError;
        if (!active) return;
        if (!session?.user) { router.replace('/umpire'); return; }
        const { data, error: profileError } = await supabase.from('profiles').select('*').eq('id', session.user.id).maybeSingle();
        if (profileError) throw profileError;
        if (!active) return;
        if (data?.role === 'player') { router.replace('/umpire'); return; }
        setProfile(data || { full_name: session.user.user_metadata?.full_name || 'Scorer' });
        setReady(true);
      } catch {
        if (active) setError('Unable to load your session. Please refresh to try again.');
      }
    }
    load();
    return () => { active = false; };
  }, [router]);

  if (!ready) return <main className="min-h-screen bg-[#021024] flex items-center justify-center p-6 text-[#B0C4D8]" role="status">{error || 'Loading scoring modes…'}</main>;

  return (
    <div className="min-h-screen bg-[#021024] text-white relative overflow-hidden">
      <AmbientCourtMotif variant="glow" />
      <div className="relative z-10">
        <Header profile={profile} showMatchLog={false} statusLabel="READY TO SCORE" />
        <main className="mx-auto max-w-5xl px-5 py-12 sm:py-20">
          <p className="text-sm font-bold tracking-[0.18em] uppercase text-[#00E5B8]">Your match. Your call.</p>
          <h1 className="mt-3 text-3xl sm:text-5xl font-black uppercase">Choose your scoring mode</h1>
          <p className="mt-4 text-[#B0C4D8] text-lg">Welcome, {profile.full_name || 'Scorer'}. How would you like to score today?</p>
          <div className="mt-9 grid gap-6 md:grid-cols-2">
            <section className="rounded-3xl border border-[#00E5B8] bg-[#0B2239] p-7 sm:p-8 flex flex-col shadow-lg">
              <div className="w-14 h-14 rounded-2xl bg-[#00E5B8]/10 text-[#00E5B8] flex items-center justify-center"><Trophy size={28} aria-hidden="true" /></div>
              <h2 className="mt-6 text-2xl font-extrabold">Basic Scoring</h2>
              <p className="mt-3 text-[#B0C4D8] leading-relaxed">A simple scoreboard for your everyday pickleball matches. Start scoring without a court assignment.</p>
              <p className="mt-6 mb-8 text-sm text-[#8BA8C5]">Score points, track serves, and undo calls. Your match is saved in this browser.</p>
              <Link href="/pikolscore?mode=basic" className="mt-auto flex items-center justify-center gap-3 rounded-xl bg-[#00E5B8] px-5 py-4 font-bold text-[#021024] hover:bg-[#42F4D1] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#00E5B8]">Start scoring <ArrowRight size={19} aria-hidden="true" /></Link>
            </section>
            <section className="rounded-3xl border border-[#24425E] bg-[#0B2239] p-7 sm:p-8 flex flex-col">
              <div className="flex items-center justify-between gap-3">
                <div className="w-14 h-14 rounded-2xl bg-[#061829] border border-[#24425E] text-[#8BA8C5] flex items-center justify-center"><Building2 size={28} aria-hidden="true" /></div>
                <span className="rounded-full border border-[#24425E] px-3 py-1 text-xs font-bold uppercase tracking-wider text-[#B0C4D8]">Wrenque</span>
              </div>
              <h2 className="mt-6 text-2xl font-extrabold">Organization Umpire</h2>
              <p className="mt-3 text-[#B0C4D8] leading-relaxed">Exclusively for Wrenque app users. Score matches for your club or organization through Wrenque.</p>
              <p className="mt-6 mb-8 text-sm text-[#8BA8C5]">Scan a Wrenque court invitation, request organizer approval, and score your assigned match.</p>
              <Link href="/organization" className="mt-auto flex items-center justify-center gap-3 rounded-xl border border-[#00E5B8] bg-[#061829] px-5 py-4 font-bold text-[#00E5B8] hover:bg-[#123C43] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#00E5B8]"><QrCode size={19} aria-hidden="true" /> Connect to court</Link>
            </section>
          </div>
        </main>
      </div>
    </div>
  );
}
