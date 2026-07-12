import { Injectable, inject } from '@angular/core';
import { SupabaseService } from './supabase.service';
import { DiaryEntry } from './diary.data';

interface DiaryRow {
  name: string;
  year: number;
  watched_date: string;
  rating: number | null;
  rewatch: boolean;
  platform: string | null;
  tags: string[];
  letterboxd_uri: string;
}

@Injectable({ providedIn: 'root' })
export class DiaryService {
  private readonly supabase = inject(SupabaseService);

  public async addEntry(entry: DiaryEntry): Promise<boolean> {
    const client = await this.supabase.getClient();
    if (!client) return false;
    const userId = await this.supabase.getCurrentUserId();
    if (!userId) return false;
    const { error } = await client
      .from('diary_entries')
      .insert({
        user_id: userId,
        name: entry.name,
        year: entry.year,
        watched_date: entry.watchedDate,
        rating: entry.rating,
        rewatch: entry.rewatch,
        platform: entry.platform,
        tags: entry.tags,
        letterboxd_uri: entry.letterboxdUri,
      });
    if (error) {
      console.warn('DiaryService: failed to add diary entry', error);
      return false;
    }
    return true;
  }

  public async loadEntries(): Promise<DiaryEntry[]> {
    const client = await this.supabase.getClient();
    if (!client) return [];
    const userId = await this.supabase.getCurrentUserId();
    if (!userId) return [];
    const { data, error } = await client
      .from('diary_entries')
      .select('name, year, watched_date, rating, rewatch, platform, tags, letterboxd_uri')
      .eq('user_id', userId)
      .order('watched_date', { ascending: false });
    if (error) {
      console.warn('DiaryService: failed to load diary_entries', error);
      return [];
    }
    return (data as DiaryRow[]).map(row => ({
      name: row.name,
      year: row.year,
      watchedDate: row.watched_date,
      rating: row.rating,
      rewatch: row.rewatch,
      platform: row.platform,
      tags: row.tags ?? [],
      letterboxdUri: row.letterboxd_uri,
    }));
  }
}
