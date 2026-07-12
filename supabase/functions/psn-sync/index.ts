import { createClient } from 'npm:@supabase/supabase-js@2';
// @ts-ignore — npm: specifier is resolved by Deno at runtime, not by the local TS server
import {
  exchangeNpssoForAccessCode,
  exchangeAccessCodeForAuthTokens,
  exchangeRefreshTokenForAuthTokens,
  getUserTitles,
  getUserTrophiesEarnedForTitle,
} from 'npm:psn-api';

// ── Supabase env ─────────────────────────────────────────────────────────────
const SUPABASE_URL              = Deno.env.get('SUPABASE_URL') ?? '';
const SUPABASE_SERVICE_ROLE_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

// ─────────────────────────────────────────────────────────────────────────────
// Entry point
// ─────────────────────────────────────────────────────────────────────────────
Deno.serve(async (request) => {
  if (request.method === 'OPTIONS') return new Response('ok', { headers: CORS });

  try {
    const authHeader = request.headers.get('Authorization') ?? '';
    if (!authHeader.startsWith('Bearer ')) return json({ error: 'Missing bearer token.' }, 401);

    const claims = decodeJwtPayload(authHeader.slice('Bearer '.length).trim());
    const userId = typeof claims.sub === 'string' ? claims.sub : '';
    if (!userId) return json({ error: 'Invalid auth token.' }, 401);

    const body = await request.json().catch(() => ({})) as { npsso?: string };
    const npsso = typeof body.npsso === 'string' ? body.npsso.trim() : '';

    const svc = getServiceClient();
    let accessToken: string;

    if (npsso) {
      // Exchange NPSSO → access code → tokens via psn-api
      const accessCode = await exchangeNpssoForAccessCode(npsso);
      const tokens = await exchangeAccessCodeForAuthTokens(accessCode);
      accessToken = tokens.accessToken;

      const expiresAt = (tokens as any).expiresAt
        ?? new Date(Date.now() + 3600 * 1000).toISOString();

      await svc.from('psn_config').upsert({
        user_id: userId,
        access_token: tokens.accessToken,
        refresh_token: tokens.refreshToken ?? '',
        token_expires_at: expiresAt,
        updated_at: new Date().toISOString(),
      });
    } else {
      // Use stored credentials
      const { data: cfg } = await svc
        .from('psn_config')
        .select('access_token, refresh_token, token_expires_at')
        .eq('user_id', userId)
        .maybeSingle();

      if (!cfg?.access_token) {
        return json({ error: 'No PSN credentials stored. Please provide your NPSSO token.' }, 400);
      }

      const expiresAt = cfg.token_expires_at ? new Date(cfg.token_expires_at) : new Date(0);
      if (expiresAt <= new Date(Date.now() + 60_000)) {
        if (cfg.refresh_token) {
          const tokens = await exchangeRefreshTokenForAuthTokens(cfg.refresh_token);
          accessToken = tokens.accessToken;
          await svc.from('psn_config').update({
            access_token: tokens.accessToken,
            refresh_token: tokens.refreshToken ?? cfg.refresh_token,
            token_expires_at: (tokens as any).expiresAt ?? new Date(Date.now() + 3600 * 1000).toISOString(),
            updated_at: new Date().toISOString(),
          }).eq('user_id', userId);
        } else {
          return json({ error: 'PSN token expired. Please provide your NPSSO token again.' }, 400);
        }
      } else {
        accessToken = cfg.access_token;
      }
    }

    // Fetch all PSN platinums
    const psnPlats = await fetchAllPlatinums(accessToken);

    // Load existing plat_log entries for dedup
    const { data: existing } = await svc
      .from('plat_log')
      .select('no, title, source')
      .eq('user_id', userId);

    const existingKeys = new Set(
      (existing ?? []).map(p => `${normalizeTitle(p.title)}|${p.source}`)
    );

    const newPlats = psnPlats.filter(p => {
      const src = normalizePlatform(p.platform);
      return !existingKeys.has(`${normalizeTitle(p.title)}|${src}`);
    });

    newPlats.sort((a, b) => a.earnedAt.localeCompare(b.earnedAt));

    const maxNo = (existing ?? []).reduce((acc, p) => Math.max(acc, p.no ?? 0), 0);
    let nextNo = maxNo + 1;

    const inserted: unknown[] = [];
    for (const plat of newPlats) {
      const { data: row } = await svc.from('plat_log').insert({
        user_id: userId,
        no: nextNo++,
        date: isoToDDMMYYYY(plat.earnedAt),
        title: plat.title,
        source: normalizePlatform(plat.platform),
        coop: '',
      }).select('id, no, date, title, source, coop').single();
      if (row) inserted.push(row);
    }

    return json({
      ok: true,
      new_plats: inserted,
      new_count: inserted.length,
      total_psn: psnPlats.length,
      already_synced: psnPlats.length - newPlats.length,
    });

  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'PSN sync failed.';
    console.error('psn-sync error:', message);
    return json({ error: message }, 500);
  }
});

// ─────────────────────────────────────────────────────────────────────────────
// PSN trophy helpers (via psn-api)
// ─────────────────────────────────────────────────────────────────────────────
interface PsnPlat {
  title: string;
  platform: string;
  earnedAt: string;
}

async function fetchAllPlatinums(accessToken: string): Promise<PsnPlat[]> {
  const auth = { accessToken };
  const allTitles: any[] = [];
  let offset = 0;
  const limit = 800;

  while (true) {
    const result = await getUserTitles(auth, 'me', { limit, offset });
    const titles: any[] = result.trophyTitles ?? [];
    allTitles.push(...titles);
    if (titles.length < limit || allTitles.length >= (result.totalItemCount ?? 0)) break;
    offset += limit;
  }

  const platTitles = allTitles.filter(t => (t.earnedTrophies?.platinum ?? 0) > 0);

  // Resolve exact platinum earned dates, 5 at a time
  const results: PsnPlat[] = [];
  for (let i = 0; i < platTitles.length; i += 5) {
    const chunk = platTitles.slice(i, i + 5);
    const resolved = await Promise.all(chunk.map(async (t) => {
      const npServiceName = normalizePlatform(t.trophyTitlePlatform) === 'PS3' ? 'trophy' : 'trophy2';
      let earnedAt: string = t.lastUpdatedDateTime ?? '';
      try {
        const earned = await getUserTrophiesEarnedForTitle(
          auth, 'me', t.npCommunicationId, 'all', { npServiceName }
        );
        const plat = (earned.trophies ?? []).find(
          (tr: any) => tr.trophyType === 'platinum' && tr.earned
        );
        if (plat?.earnedDateTime) earnedAt = plat.earnedDateTime;
      } catch {
        // fall back to lastUpdatedDateTime
      }
      return { title: t.trophyTitleName, platform: t.trophyTitlePlatform, earnedAt };
    }));
    results.push(...resolved);
  }

  return results;
}

// ─────────────────────────────────────────────────────────────────────────────
// Utilities
// ─────────────────────────────────────────────────────────────────────────────
function normalizePlatform(platform: string): 'PS3' | 'PS4' | 'PS5' {
  if (platform?.includes('PS5')) return 'PS5';
  if (platform?.includes('PS4')) return 'PS4';
  return 'PS3';
}

function normalizeTitle(title: string): string {
  return title
    .toLowerCase()
    .replace(/[®™©]/g, '')
    .replace(/['']/g, "'")
    .replace(/[""]/g, '"')
    .replace(/\s+/g, ' ')
    .trim();
}

function isoToDDMMYYYY(iso: string): string {
  const d = new Date(iso);
  const dd = String(d.getUTCDate()).padStart(2, '0');
  const mm = String(d.getUTCMonth() + 1).padStart(2, '0');
  const yyyy = d.getUTCFullYear();
  return `${dd}/${mm}/${yyyy}`;
}

function decodeJwtPayload(token: string): Record<string, unknown> {
  const parts = token.split('.');
  if (parts.length < 2) throw new Error('JWT payload is missing.');
  const base64 = parts[1].replace(/-/g, '+').replace(/_/g, '/');
  return JSON.parse(atob(base64.padEnd(Math.ceil(base64.length / 4) * 4, '='))) as Record<string, unknown>;
}

function getServiceClient() {
  return createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
}

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...CORS, 'Content-Type': 'application/json' },
  });
}
