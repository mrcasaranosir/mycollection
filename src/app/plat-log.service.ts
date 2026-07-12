import { Injectable, inject } from '@angular/core';
import { SupabaseService } from './supabase.service';

export interface PlatEntry {
  id?: string;
  no: number;
  date: string;
  title: string;
  source: string;
  coop: string;
}

@Injectable({ providedIn: 'root' })
export class PlatLogService {
  private readonly supabase = inject(SupabaseService);

  public async loadEntries(): Promise<PlatEntry[]> {
    const client = await this.supabase.getClient();
    if (!client) return [];
    const userId = await this.supabase.getCurrentUserId();
    if (!userId) return [];
    const { data, error } = await client
      .from('plat_log')
      .select('id, no, date, title, source, coop')
      .eq('user_id', userId)
      .order('no', { ascending: true });
    if (error) { console.warn('PlatLogService: failed to load', error); return []; }
    return (data ?? []) as PlatEntry[];
  }

  public async addEntry(entry: Omit<PlatEntry, 'id'>): Promise<PlatEntry | null> {
    const client = await this.supabase.getClient();
    if (!client) return null;
    const userId = await this.supabase.getCurrentUserId();
    if (!userId) return null;
    const { data, error } = await client
      .from('plat_log')
      .insert({ user_id: userId, ...entry })
      .select('id, no, date, title, source, coop')
      .single();
    if (error) { console.warn('PlatLogService: failed to add', error); return null; }
    return data as PlatEntry;
  }

  public async deleteEntry(id: string): Promise<boolean> {
    const client = await this.supabase.getClient();
    if (!client) return false;
    const userId = await this.supabase.getCurrentUserId();
    if (!userId) return false;
    const { error } = await client
      .from('plat_log')
      .delete()
      .eq('id', id)
      .eq('user_id', userId);
    if (error) { console.warn('PlatLogService: failed to delete', error); return false; }
    return true;
  }
}
