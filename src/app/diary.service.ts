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
