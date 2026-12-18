import { Injectable, inject } from '@angular/core';
import { SupabaseService } from './supabase.service';

export interface PosterQuery {
  id: number;
  title: string;
  year?: string;
}

export interface PosterResult {
  id: number;
  posterPath: string | null;
  tmdbId: number | null;
  director?: string | null;
  year?: string | null;
  runtime?: number | null;
  genres?: string[] | null;
}

export interface MovieMatch {
  tmdbId: number;
  title: string;
  year: string | null;
  posterPath: string | null;
}

export interface PosterOption {
  filePath: string;
  width: number;
  height: number;
  voteAverage: number;
  language: string | null;
}

const CHUNK_SIZE = 15;
const TMDB_IMAGE_BASE = 'https://image.tmdb.org/t/p/';

@Injectable({ providedIn: 'root' })
export class PosterService {
  private readonly supabase = inject(SupabaseService);

  public posterUrl(posterPath: string | null | undefined, size: 'w92' | 'w154' = 'w92'): string | null {
    return posterPath ? `${TMDB_IMAGE_BASE}${size}${posterPath}` : null;
  }

  /** Looks up TMDb posters for the given movies, in small batches. */
  public async fetchPosters(queries: PosterQuery[]): Promise<Map<number, PosterResult>> {
    const results = new Map<number, PosterResult>();
    if (queries.length === 0) return results;
    const client = await this.supabase.getClient();
    if (!client) return results;

    for (let i = 0; i < queries.length; i += CHUNK_SIZE) {
      const chunk = queries.slice(i, i + CHUNK_SIZE);
      try {
        const { data, error } = await client.functions.invoke('tmdb-poster', {
          body: { items: chunk },
        });
        if (error) { console.warn('PosterService: lookup failed', error); continue; }
        const chunkResults = (data as { results?: PosterResult[] })?.results ?? [];
        for (const result of chunkResults) results.set(result.id, result);
      } catch (err) {
        console.warn('PosterService: lookup failed', err);
      }
    }
    return results;
  }

  /** Searches TMDb by title/year so the user can pick the correct film. */
  public async searchMovies(title: string, year?: string): Promise<MovieMatch[]> {
    const client = await this.supabase.getClient();
    if (!client) return [];
    try {
      const { data, error } = await client.functions.invoke('tmdb-poster', {
        body: { searchTitle: title, searchYear: year },
      });
      if (error) { console.warn('PosterService: search failed', error); return []; }
      return (data as { matches?: MovieMatch[] })?.matches ?? [];
    } catch (err) {
      console.warn('PosterService: search failed', err);
      return [];
    }
  }

  /** Director and runtime for a specific TMDb film. */
  public async fetchDetails(tmdbId: number): Promise<{ director: string | null; runtime: number | null; genres?: string[] | null } | null> {
    const client = await this.supabase.getClient();
    if (!client) return null;
    try {
      const { data, error } = await client.functions.invoke('tmdb-poster', {
        body: { detailsTmdbId: tmdbId },
      });
      if (error) { console.warn('PosterService: details failed', error); return null; }
      return data as { director: string | null; runtime: number | null; genres?: string[] | null };
    } catch (err) {
      console.warn('PosterService: details failed', err);
      return null;
    }
  }

  /** All poster art TMDb has for a given movie, so the user can pick an alternate. */
  public async fetchPosterOptions(tmdbId: number): Promise<PosterOption[]> {
    const client = await this.supabase.getClient();
    if (!client) return [];
    try {
      const { data, error } = await client.functions.invoke('tmdb-poster', {
        body: { posterTmdbId: tmdbId },
      });
      if (error) { console.warn('PosterService: poster options failed', error); return []; }
      return (data as { posters?: PosterOption[] })?.posters ?? [];
    } catch (err) {
      console.warn('PosterService: poster options failed', err);
      return [];
    }
  }
}
