import { confirmMatchResult } from '@/lib/confirm-match-result';
import { NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import {
  buildMatchResultPayload,
  dispatchMatchWebhook,
} from '@/lib/match-results';
import { getAssignedUmpireId, getCourtNumber } from '../lobby/route';

const supabaseAdmin =
  process.env.NEXT_PUBLIC_SUPABASE_URL && process.env.SUPABASE_SERVICE_ROLE_KEY
    ? createClient(
        process.env.NEXT_PUBLIC_SUPABASE_URL,
        process.env.SUPABASE_SERVICE_ROLE_KEY,
        {
          auth: {
            autoRefreshToken: false,
            persistSession: false,
          },
        }
      )
    : null;

async function authorizeRequest(request, { allowWebhookSecret = false } = {}) {
  const authHeader = request.headers.get('authorization') || '';
  const bearerToken = authHeader.replace(/^Bearer\s+/i, '').trim();
  const apiKeyHeader = (
    request.headers.get('x-api-key') ||
    request.headers.get('x-webhook-secret') ||
    ''
  ).trim();

  const configuredSecret = (process.env.MATCH_WEBHOOK_SECRET || '').trim();

  if (allowWebhookSecret && configuredSecret) {
    if (bearerToken === configuredSecret || apiKeyHeader === configuredSecret) {
      return { authorized: true, mode: 'webhook_secret', user: null };
    }
  }

  if (!bearerToken || !supabaseAdmin) {
    return { authorized: false, mode: null, user: null };
  }

  const {
    data: { user },
    error,
  } = await supabaseAdmin.auth.getUser(bearerToken);

  if (error || !user) {
    return { authorized: false, mode: null, user: null };
  }

  return { authorized: true, mode: 'supabase_user', user };
}

/**
 * GET /api/match/results
 * Query parameters:
 * - sessionId (optional): UUID of a specific match session
 * - courtNumber (optional): Filter completed matches by court (1-4)
 * - limit (optional): Number of completed matches to return (default 10, max 50)
 */
export async function GET(request) {
  try {
    if (!supabaseAdmin) {
      return NextResponse.json(
        { error: 'Supabase admin client is not configured' },
        { status: 500 }
      );
    }

    const auth = await authorizeRequest(request, { allowWebhookSecret: true });
    if (!auth.authorized) {
      return NextResponse.json(
        { error: 'Unauthorized: valid Bearer token or X-API-Key required' },
        { status: 401 }
      );
    }

    const { searchParams } = new URL(request.url);
    const sessionId = searchParams.get('sessionId');
    const courtNumberParam = searchParams.get('courtNumber');
    const limitParam = Math.min(
      50,
      Math.max(1, Number(searchParams.get('limit')) || 10)
    );

    if (sessionId) {
      const { data: session, error: sessErr } = await supabaseAdmin
        .from('match_sessions')
        .select('*')
        .eq('id', sessionId)
        .maybeSingle();

      if (sessErr || !session) {
        return NextResponse.json(
          { error: sessErr?.message || 'Match session not found' },
          { status: 404 }
        );
      }

      if (session.player_names?.confirmedResult) {
        return NextResponse.json({
          success: true,
          result: session.player_names.confirmedResult,
        });
      }

      const { data: events } = await supabaseAdmin
        .from('match_events')
        .select('*')
        .eq('session_id', sessionId)
        .eq('status', 'active')
        .order('sequence', { ascending: true });

      const result = buildMatchResultPayload({
        session,
        events: events || [],
        confirmedAt: session.completed_at || session.updated_at,
      });

      return NextResponse.json({
        success: true,
        result,
      });
    }

    let query = supabaseAdmin
      .from('match_sessions')
      .select('*')
      .eq('status', 'completed')
      .order('updated_at', { ascending: false })
      .limit(limitParam);

    const { data: sessions, error: listErr } = await query;
    if (listErr) {
      return NextResponse.json({ error: listErr.message }, { status: 500 });
    }

    const targetCourt = courtNumberParam ? Number(courtNumberParam) : null;
    const filteredSessions = (sessions || []).filter((s) =>
      targetCourt ? getCourtNumber(s) === targetCourt : true
    );

    const sessionIds = filteredSessions.map((s) => s.id);
    let eventsBySession = {};

    if (sessionIds.length > 0) {
      const { data: allEvents } = await supabaseAdmin
        .from('match_events')
        .select('*')
        .in('session_id', sessionIds)
        .eq('status', 'active')
        .order('sequence', { ascending: true });

      (allEvents || []).forEach((ev) => {
        if (!eventsBySession[ev.session_id]) {
          eventsBySession[ev.session_id] = [];
        }
        eventsBySession[ev.session_id].push(ev);
      });
    }

    const results = filteredSessions.map((s) => {
      if (s.player_names?.confirmedResult) {
        return s.player_names.confirmedResult;
      }
      return buildMatchResultPayload({
        session: s,
        events: eventsBySession[s.id] || [],
        confirmedAt: s.completed_at || s.updated_at,
      });
    });

    return NextResponse.json({
      success: true,
      count: results.length,
      results,
    });
  } catch (err) {
    console.error('[API GET /api/match/results] Error:', err);
    return NextResponse.json(
      { error: 'Internal server error' },
      { status: 500 }
    );
  }
}

/**
 * POST /api/match/results
 * Finalizes/confirms a concluded match, persists the final result & logs,
 * closes the court session, and dispatches the outbound webhook to the external app.
 */
export async function POST(request) {
  try {
    const auth = await authorizeRequest(request, { allowWebhookSecret: false });
    if (!auth.authorized || !auth.user) {
      return NextResponse.json(
        { error: 'Unauthorized: valid umpire session required' },
        { status: 401 }
      );
    }

    const body = await request.json();
    const result = await confirmMatchResult({ sessionId: body?.sessionId, clientSnapshot: body?.clientSnapshot, client: supabaseAdmin, userId: auth.user.id });
    return NextResponse.json(result);
  } catch (err) {
    console.error('[API POST /api/match/results] Error:', err);
    return NextResponse.json(
      { error: err.status ? err.message : 'Unable to confirm the result. Please retry.' },
      { status: err.status || 500 }
    );
  }
}
