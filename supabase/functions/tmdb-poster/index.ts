// @ts-ignore — Deno global is resolved at runtime, not by the local TS server
const TMDB_API_KEY = Deno.env.get('TMDB_API_KEY') ?? '';

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

interface PosterQuery {
  id: number;
  title: string;
  year?: string;
}

interface PosterResult {
  id: number;
  posterPath: string | null;
  tmdbId: number | null;
  /** Director name(s), comma-separated. Null if TMDb has none. */
  director?: string | null;
  /** Four-digit release year. Null if TMDb has none. */
  year?: string | null;
  /** Running time in minutes. Null if TMDb has none. */
  runtime?: number | null;
  /** TMDb genre names, main genre first. */
  genres?: string[] | null;
}

interface MovieMatch {
  tmdbId: number;
  title: string;
  year: string | null;
  posterPath: string | null;
}

interface PosterOption {
  filePath: string;
  width: number;
  height: number;
  voteAverage: number;
  language: string | null;
}

interface RequestBody {
  items?: PosterQuery[];
  searchTitle?: string;
  searchYear?: string;
  posterTmdbId?: number;
  detailsTmdbId?: number;
  releaseTmdbIds?: number[];
  upcoming?: { from: string; to: string; kind?: 'theatrical' | 'physical'; page?: number };
}

type ReleaseStatus = 'confirmed' | 'provisional' | 'unknown';

interface ReleaseDate {
  date: string | null;
  status: ReleaseStatus;
  /** Where the date came from: 'uk' = TMDb's UK listing, 'primary' = TMDb's main (often US) date. */
  source: 'uk' | 'primary' | null;
}

interface ReleaseInfo {
  tmdbId: number;
  title: string;
  year: string | null;
  posterPath: string | null;
  /** TMDb production status, e.g. Released, Post Production, Planned. */
  tmdbStatus: string | null;
  theatrical: ReleaseDate;
  physical: ReleaseDate;
}

// ─────────────────────────────────────────────────────────────────────────────
// Entry point
// ─────────────────────────────────────────────────────────────────────────────
// @ts-ignore — Deno global is resolved at runtime, not by the local TS server
Deno.serve(async (request: Request) => {
  if (request.method === 'OPTIONS') return new Response('ok', { headers: CORS });

  if (!request.headers.get('Authorization')) {
    return json({ error: 'Missing bearer token.' }, 401);
  }

  if (!TMDB_API_KEY) {
    return json({ error: 'TMDB_API_KEY is not configured.' }, 500);
  }

  try {
    const body = await request.json().catch(() => ({})) as RequestBody;

    if (typeof body.posterTmdbId === 'number') {
      return json({ posters: await fetchPosterOptions(body.posterTmdbId) });
    }

    if (typeof body.detailsTmdbId === 'number') {
      return json(await fetchDetails(body.detailsTmdbId));
    }

    if (Array.isArray(body.releaseTmdbIds)) {
      const ids = body.releaseTmdbIds.filter((id) => typeof id === 'number').slice(0, 25);
      const infos: ReleaseInfo[] = [];
      for (let i = 0; i < ids.length; i += 5) {
        const chunk = await Promise.all(ids.slice(i, i + 5).map((id) => fetchReleaseInfo(id)));
        for (const info of chunk) if (info) infos.push(info);
      }
      return json({ releases: infos });
    }

    if (body.upcoming && typeof body.upcoming.from === 'string' && typeof body.upcoming.to === 'string') {
      return json(await fetchUpcoming(body.upcoming));
    }

    if (typeof body.searchTitle === 'string' && body.searchTitle.trim()) {
      return json({ matches: await searchMovies(body.searchTitle, body.searchYear) });
    }

    const items = Array.isArray(body.items) ? body.items.slice(0, 25) : [];
    if (items.length === 0) return json({ results: [] });

    const results: PosterResult[] = [];
    // TMDb's search endpoint is per-title; look them up a handful at a time
    // to stay well under TMDb's ~40 requests/10s rate limit.
    for (let i = 0; i < items.length; i += 5) {
      const chunk = items.slice(i, i + 5);
      const resolved = await Promise.all(chunk.map((item) => searchPoster(item)));
      results.push(...resolved);
    }

    return json({ results });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Poster lookup failed.';
    console.error('tmdb-poster error:', message);
    return json({ error: message }, 500);
  }
});

// ─────────────────────────────────────────────────────────────────────────────
// TMDb search
// ─────────────────────────────────────────────────────────────────────────────
async function searchPoster(item: PosterQuery): Promise<PosterResult> {
  const empty: PosterResult = { id: item.id, posterPath: null, tmdbId: null, director: null, year: null, runtime: null, genres: null };
  const title = (item.title ?? '').trim();
  if (!title) return empty;

  const url = new URL('https://api.themoviedb.org/3/search/movie');
  url.searchParams.set('api_key', TMDB_API_KEY);
  url.searchParams.set('query', title);
  url.searchParams.set('include_adult', 'false');
  if (item.year) url.searchParams.set('year', item.year);

  try {
    const res = await fetch(url.toString());
    if (!res.ok) return empty;
    const data = await res.json();
    const results: any[] = data.results ?? [];
    const best = pickBestMatch(title, results);
    if (!best) return empty;
    const details = await fetchDetails(best.id);
    return {
      id: item.id,
      posterPath: best.poster_path ?? null,
      tmdbId: best.id ?? null,
      director: details.director,
      runtime: details.runtime,
      genres: details.genres,
      year: typeof best.release_date === 'string' && best.release_date.length >= 4 ? best.release_date.slice(0, 4) : null,
    };
  } catch {
    return empty;
  }
}

// TMDb ranks newer, more popular films first, so a plain title like "Top Gun"
// would otherwise match "Top Gun: Maverick". Prefer an exact title match (the
// most-voted one if there are several), and only fall back to the top result.
function pickBestMatch(title: string, results: any[]): any | null {
  if (results.length === 0) return null;
  // First look for the exact title, then allow "The"/"A" to differ.
  for (const ignoreArticle of [false, true]) {
    const wanted = normalizeTitle(title, ignoreArticle);
    const exact = results.filter((r) =>
      normalizeTitle(r.title, ignoreArticle) === wanted ||
      normalizeTitle(r.original_title, ignoreArticle) === wanted
    );
    if (exact.length > 0) {
      return exact.reduce((a, b) => ((b.vote_count ?? 0) > (a.vote_count ?? 0) ? b : a));
    }
  }
  return results[0];
}

function normalizeTitle(value: unknown, ignoreArticle: boolean): string {
  let text = String(value ?? '')
    .toLowerCase()
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .replace(/&/g, 'and');
  if (ignoreArticle) text = text.replace(/^(the|a|an) /, '');
  return text.replace(/[^a-z0-9]/g, '');
}

async function fetchDetails(tmdbId: number): Promise<{ director: string | null; runtime: number | null; genres: string[] | null }> {
  const none = { director: null, runtime: null, genres: null };
  try {
    const url = new URL(`https://api.themoviedb.org/3/movie/${tmdbId}`);
    url.searchParams.set('api_key', TMDB_API_KEY);
    url.searchParams.set('append_to_response', 'credits');
    const res = await fetch(url.toString());
    if (!res.ok) return none;
    const data = await res.json();
    const names: string[] = [];
    for (const person of data.credits?.crew ?? []) {
      if (person.job === 'Director' && !names.includes(person.name)) names.push(person.name);
    }
    return {
      director: names.length > 0 ? names.join(', ') : null,
      runtime: typeof data.runtime === 'number' && data.runtime > 0 ? data.runtime : null,
      genres: Array.isArray(data.genres) ? data.genres.map((g: any) => String(g.name)).filter(Boolean) : null,
    };
  } catch {
    return none;
  }
}

async function searchMovies(title: string, year?: string): Promise<MovieMatch[]> {
  const url = new URL('https://api.themoviedb.org/3/search/movie');
  url.searchParams.set('api_key', TMDB_API_KEY);
  url.searchParams.set('query', title.trim());
  url.searchParams.set('include_adult', 'false');
  if (year) url.searchParams.set('year', year);

  const res = await fetch(url.toString());
  if (!res.ok) return [];
  const data = await res.json();
  const results: any[] = data.results ?? [];
  return results.slice(0, 20).map((r) => ({
    tmdbId: r.id,
    title: r.title,
    year: typeof r.release_date === 'string' && r.release_date.length >= 4 ? r.release_date.slice(0, 4) : null,
    posterPath: r.poster_path ?? null,
  }));
}

// Every poster image TMDb has for a given movie (not just the primary one).
async function fetchPosterOptions(tmdbId: number): Promise<PosterOption[]> {
  const url = new URL(`https://api.themoviedb.org/3/movie/${tmdbId}/images`);
  url.searchParams.set('api_key', TMDB_API_KEY);
  // English + no-language (textless) posters cover almost every case without
  // pulling in dozens of foreign-language variants.
  url.searchParams.set('include_image_language', 'en,null');

  const res = await fetch(url.toString());
  if (!res.ok) return [];
  const data = await res.json();
  const posters: any[] = data.posters ?? [];
  return posters
    .sort((a, b) => (b.vote_average ?? 0) - (a.vote_average ?? 0))
    .slice(0, 24)
    .map((p) => ({
      filePath: p.file_path,
      width: p.width,
      height: p.height,
      voteAverage: p.vote_average ?? 0,
      language: p.iso_639_1 ?? null,
    }));
}

// ─────────────────────────────────────────────────────────────────────────────
// UK release dates (theatrical and physical are always kept separate)
// TMDb release types: 1 premiere, 2 limited cinema, 3 cinema, 4 digital, 5 physical, 6 TV
// ─────────────────────────────────────────────────────────────────────────────
async function fetchReleaseInfo(tmdbId: number): Promise<ReleaseInfo | null> {
  try {
    const url = new URL(`https://api.themoviedb.org/3/movie/${tmdbId}`);
    url.searchParams.set('api_key', TMDB_API_KEY);
    url.searchParams.set('append_to_response', 'release_dates');
    const res = await fetch(url.toString());
    if (!res.ok) return null;
    return toReleaseInfo(await res.json());
  } catch {
    return null;
  }
}

function toReleaseInfo(data: any): ReleaseInfo {
  const gb = (data.release_dates?.results ?? []).find((r: any) => r.iso_3166_1 === 'GB');
  const gbDates = (types: number[]): string | null => {
    const dates = (gb?.release_dates ?? [])
      .filter((d: any) => types.includes(d.type) && typeof d.release_date === 'string')
      .map((d: any) => d.release_date.slice(0, 10))
      .sort();
    return dates[0] ?? null;
  };
  const settled = ['Released', 'Post Production'].includes(data.status);
  const ukCinema = gbDates([3, 2]);
  const primary = typeof data.release_date === 'string' && data.release_date ? data.release_date : null;
  const theatrical: ReleaseDate = ukCinema
    ? { date: ukCinema, status: settled ? 'confirmed' : 'provisional', source: 'uk' }
    : primary
      ? { date: primary, status: 'provisional', source: 'primary' }
      : { date: null, status: 'unknown', source: null };
  const ukDisc = gbDates([5]);
  const physical: ReleaseDate = ukDisc
    ? { date: ukDisc, status: 'confirmed', source: 'uk' }
    : { date: null, status: 'unknown', source: null };
  return {
    tmdbId: data.id,
    title: data.title,
    year: primary ? primary.slice(0, 4) : null,
    posterPath: data.poster_path ?? null,
    tmdbStatus: data.status ?? null,
    theatrical,
    physical,
  };
}

async function fetchUpcoming(q: { from: string; to: string; kind?: 'theatrical' | 'physical'; page?: number }) {
  const kind = q.kind === 'physical' ? 'physical' : 'theatrical';
  const url = new URL('https://api.themoviedb.org/3/discover/movie');
  url.searchParams.set('api_key', TMDB_API_KEY);
  url.searchParams.set('region', 'GB');
  url.searchParams.set('release_date.gte', q.from);
  url.searchParams.set('release_date.lte', q.to);
  url.searchParams.set('with_release_type', kind === 'physical' ? '5' : '2|3');
  url.searchParams.set('sort_by', 'popularity.desc');
  url.searchParams.set('include_adult', 'false');
  url.searchParams.set('page', String(Math.max(1, Math.min(20, q.page ?? 1))));
  const res = await fetch(url.toString());
  if (!res.ok) return { releases: [], totalPages: 0 };
  const data = await res.json();
  const ids: number[] = (data.results ?? []).slice(0, 20).map((r: any) => r.id);
  const releases: ReleaseInfo[] = [];
  for (let i = 0; i < ids.length; i += 5) {
    const chunk = await Promise.all(ids.slice(i, i + 5).map((id) => fetchReleaseInfo(id)));
    for (const info of chunk) if (info) releases.push(info);
  }
  return { releases, totalPages: Math.min(20, data.total_pages ?? 1) };
}

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...CORS, 'Content-Type': 'application/json' },
  });
}
