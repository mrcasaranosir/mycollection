import { Injectable, computed, inject, signal } from '@angular/core';
import { SupabaseService } from '../supabase.service';
import { PosterService } from '../poster.service';
import { DiaryFilm, DiaryFilmDraft, byWatchedDesc } from './diary-model';

interface FilmDiaryRow {
  id: number;
  watched_date: string;
  name: string;
  year: number | null;
  director: string | null;
  rating: number | string | null;
  rewatch: boolean;
  tags: string[] | null;
  flags: string[] | null;
  foreign_language: string | null;
  notes: string | null;
  tmdb_id: number | null;
  poster_path: string | null;
  runtime: number | null;
  genres: string[] | null;
}

const TABLE = 'film_diary';
const COLUMNS = 'id, watched_date, name, year, director, rating, rewatch, tags, flags, foreign_language, notes, tmdb_id, poster_path, runtime, genres';
const PAGE = 1000;

/** Loads and saves the Film Diary, and keeps one shared, newest-first list for every diary page. */
@Injectable({ providedIn: 'root' })
export class DiaryStore {
  private readonly supabase = inject(SupabaseService);
  private readonly posters = inject(PosterService);

  private readonly _films = signal<DiaryFilm[]>([]);
  public readonly films = this._films.asReadonly();
  public readonly loaded = signal(false);
  public readonly error = signal('');

  /** Film being added or edited in the shared form: null = closed, 'new' = adding. */
  public readonly editing = signal<DiaryFilm | 'new' | null>(null);
  /** Values to start a new entry with (e.g. "log again" from a film page). */
  public readonly newDefaults = signal<Partial<DiaryFilmDraft> | null>(null);

  public readonly years = computed(() => {
    const set = new Set(this._films().map(f => Number(f.watchedDate.slice(0, 4))));
    return [...set].sort((a, b) => b - a);
  });

  private loading: Promise<void> | null = null;

  public ensureLoaded(): Promise<void> {
    if (!this.loading) this.loading = this.load();
    return this.loading;
  }

  public byId(id: number): DiaryFilm | undefined {
    return this._films().find(f => f.id === id);
  }

  /** Every logged viewing of the same film (same title and release year), oldest first. */
  public viewingsOf(film: DiaryFilm): DiaryFilm[] {
    const key = filmKey(film);
    return this._films().filter(f => filmKey(f) === key).sort((a, b) => -byWatchedDesc(a, b));
  }

  public openNew(defaults: Partial<DiaryFilmDraft> | null = null) {
    this.newDefaults.set(defaults);
    this.editing.set('new');
  }

  public openEdit(film: DiaryFilm) {
    this.newDefaults.set(null);
    this.editing.set(film);
  }

  public closeEditor() {
    this.editing.set(null);
  }

  public async add(draft: DiaryFilmDraft): Promise<DiaryFilm | null> {
    const client = await this.supabase.getClient();
    if (!client) return null;
    const enriched = await this.enrich(draft);
    const { data, error } = await client.from(TABLE).insert(toRow(enriched)).select(COLUMNS).single();
    if (error || !data) {
      console.warn('DiaryStore: add failed', error);
      return null;
    }
    const film = fromRow(data as FilmDiaryRow);
    this._films.update(list => [film, ...list].sort(byWatchedDesc));
    return film;
  }

  public async update(film: DiaryFilm, draft: DiaryFilmDraft): Promise<DiaryFilm | null> {
    const client = await this.supabase.getClient();
    if (!client) return null;
    const changedFilm = draft.name.trim() !== film.name || draft.year !== film.year;
    const base = changedFilm ? { ...draft, tmdbId: null, posterPath: null, runtime: null, genres: null } : draft;
    const enriched = await this.enrich(base);
    const { data, error } = await client.from(TABLE).update(toRow(enriched)).eq('id', film.id).select(COLUMNS).single();
    if (error || !data) {
      console.warn('DiaryStore: update failed', error);
      return null;
    }
    const saved = fromRow(data as FilmDiaryRow);
    this._films.update(list => list.map(f => (f.id === film.id ? saved : f)).sort(byWatchedDesc));
    return saved;
  }

  public async remove(film: DiaryFilm): Promise<boolean> {
    const client = await this.supabase.getClient();
    if (!client) return false;
    const { error } = await client.from(TABLE).delete().eq('id', film.id);
    if (error) {
      console.warn('DiaryStore: delete failed', error);
      return false;
    }
    this._films.update(list => list.filter(f => f.id !== film.id));
    return true;
  }

  private async load(): Promise<void> {
    this.error.set('');
    const client = await this.supabase.getClient();
    if (!client) {
      this.error.set('Could not connect to the database.');
      this.loaded.set(true);
      return;
    }
    const all: DiaryFilm[] = [];
    // Supabase returns at most 1,000 rows per request, so page through.
    for (let from = 0; ; from += PAGE) {
      const { data, error } = await client
        .from(TABLE)
        .select(COLUMNS)
        .order('watched_date', { ascending: false })
        .order('id', { ascending: false })
        .range(from, from + PAGE - 1);
      if (error) {
        console.warn('DiaryStore: load failed', error);
        this.error.set('Your diary could not be loaded. Try refreshing the page.');
        break;
      }
      const rows = (data ?? []) as FilmDiaryRow[];
      all.push(...rows.map(fromRow));
      if (rows.length < PAGE) break;
    }
    this._films.set(all);
    this.loaded.set(true);
  }

  /** Fills in poster, TMDb id, runtime, and a blank director or year, from TMDb. */
  private async enrich(draft: DiaryFilmDraft): Promise<DiaryFilmDraft> {
    if (draft.posterPath && draft.tmdbId) {
      if (draft.genres?.length && draft.runtime) return draft;
      // Known film: just fill in the details that are missing.
      const d = await this.posters.fetchDetails(draft.tmdbId);
      if (!d) return draft;
      return {
        ...draft,
        genres: draft.genres?.length ? draft.genres : (d.genres ?? draft.genres ?? null),
        runtime: draft.runtime ?? d.runtime,
        director: draft.director?.trim() ? draft.director : (d.director ?? draft.director),
      };
    }
    try {
      const results = await this.posters.fetchPosters([
        { id: 0, title: draft.name, year: draft.year ? String(draft.year) : undefined },
      ]);
      const r = results.get(0);
      if (!r || !r.tmdbId) return draft;
      return {
        ...draft,
        tmdbId: r.tmdbId,
        posterPath: r.posterPath,
        runtime: r.runtime ?? draft.runtime,
        genres: r.genres ?? draft.genres ?? null,
        director: draft.director?.trim() ? draft.director : (r.director ?? draft.director),
        year: draft.year ?? (r.year ? Number(r.year) : null),
      };
    } catch {
      return draft;
    }
  }
}

function filmKey(f: DiaryFilm): string {
  return `${f.name.trim().toLowerCase()}|${f.year ?? ''}`;
}

function fromRow(r: FilmDiaryRow): DiaryFilm {
  return {
    id: r.id,
    watchedDate: r.watched_date,
    name: r.name,
    year: r.year,
    director: r.director,
    rating: r.rating === null || r.rating === undefined ? null : Number(r.rating),
    rewatch: !!r.rewatch,
    tags: r.tags ?? [],
    flags: r.flags ?? [],
    foreignLanguage: r.foreign_language,
    notes: r.notes,
    tmdbId: r.tmdb_id,
    posterPath: r.poster_path,
    runtime: r.runtime,
    genres: r.genres,
  };
}

function toRow(d: DiaryFilmDraft) {
  return {
    watched_date: d.watchedDate,
    name: d.name.trim(),
    year: d.year,
    director: d.director?.trim() || null,
    rating: d.rating,
    rewatch: d.rewatch,
    tags: d.tags,
    flags: d.flags,
    foreign_language: d.foreignLanguage?.trim() || null,
    notes: d.notes?.trim() || null,
    tmdb_id: d.tmdbId,
    poster_path: d.posterPath,
    runtime: d.runtime,
    genres: d.genres ?? null,
  };
}
