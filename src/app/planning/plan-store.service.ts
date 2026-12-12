import { Injectable, computed, inject, signal } from '@angular/core';
import { SupabaseService } from '../supabase.service';
import {
  PlanEntry, PlanEntryDraft, PlanGroup, PlanGroupDraft, PlanMonth, ReleaseInfo, ReleaseKind, ReleaseStatus,
  parseIso, shiftToYear, sortBetween, todayIso,
} from './plan-model';

interface EntryRow {
  id: number; year: number; month: number | null; view_date: string | null; group_id: number | null;
  sort_order: number; tmdb_id: number | null; title: string; release_year: number | null; poster_path: string | null;
  status: string; watched_date: string | null; viewing_type: string; is_new_release: boolean;
  release_date: string | null; release_kind: string | null; release_status: string | null; release_manual: boolean;
  notes: string | null; diary_id: number | null; created_at: string;
}

interface GroupRow {
  id: number; year: number; home_month: number | null; sort_order: number; name: string; description: string | null;
  plan_type: string | null; start_date: string | null; end_date: string | null; release_tmdb_id: number | null;
  release_title: string | null; release_kind: string | null; release_date: string | null; release_status: string | null;
  release_manual: boolean; artwork_path: string | null; created_at: string;
}

const ENTRIES = 'plan_entries';
const GROUPS = 'plan_groups';
const MONTHS = 'plan_months';

function fromEntryRow(r: EntryRow): PlanEntry {
  return {
    id: Number(r.id), year: r.year, month: r.month, viewDate: r.view_date, groupId: r.group_id == null ? null : Number(r.group_id),
    sortOrder: Number(r.sort_order), tmdbId: r.tmdb_id, title: r.title, releaseYear: r.release_year, posterPath: r.poster_path,
    status: (r.status as PlanEntry['status']) ?? 'planned', watchedDate: r.watched_date,
    viewingType: r.viewing_type === 'cinema' ? 'cinema' : 'home', isNewRelease: !!r.is_new_release,
    releaseDate: r.release_date, releaseKind: (r.release_kind as ReleaseKind) ?? null,
    releaseStatus: (r.release_status as ReleaseStatus) ?? null, releaseManual: !!r.release_manual,
    notes: r.notes, diaryId: r.diary_id == null ? null : Number(r.diary_id), createdAt: r.created_at,
  };
}

function toEntryRow(e: PlanEntryDraft & { id?: number }): Record<string, unknown> {
  const row: Record<string, unknown> = {
    year: e.year, month: e.month, view_date: e.viewDate, group_id: e.groupId, sort_order: e.sortOrder,
    tmdb_id: e.tmdbId, title: e.title, release_year: e.releaseYear, poster_path: e.posterPath, status: e.status,
    watched_date: e.watchedDate, viewing_type: e.viewingType, is_new_release: e.isNewRelease,
    release_date: e.releaseDate, release_kind: e.releaseKind, release_status: e.releaseStatus,
    release_manual: e.releaseManual, notes: e.notes, diary_id: e.diaryId, updated_at: new Date().toISOString(),
  };
  if (e.id != null) row['id'] = e.id;
  return row;
}

function fromGroupRow(r: GroupRow): PlanGroup {
  return {
    id: Number(r.id), year: r.year, homeMonth: r.home_month, sortOrder: Number(r.sort_order), name: r.name,
    description: r.description, planType: r.plan_type, startDate: r.start_date, endDate: r.end_date,
    releaseTmdbId: r.release_tmdb_id, releaseTitle: r.release_title, releaseKind: (r.release_kind as ReleaseKind) ?? null,
    releaseDate: r.release_date, releaseStatus: (r.release_status as ReleaseStatus) ?? null, releaseManual: !!r.release_manual,
    artworkPath: r.artwork_path, createdAt: r.created_at,
  };
}

function toGroupRow(g: PlanGroupDraft & { id?: number }): Record<string, unknown> {
  const row: Record<string, unknown> = {
    year: g.year, home_month: g.homeMonth, sort_order: g.sortOrder, name: g.name, description: g.description,
    plan_type: g.planType, start_date: g.startDate, end_date: g.endDate, release_tmdb_id: g.releaseTmdbId,
    release_title: g.releaseTitle, release_kind: g.releaseKind, release_date: g.releaseDate,
    release_status: g.releaseStatus, release_manual: g.releaseManual, artwork_path: g.artworkPath,
    updated_at: new Date().toISOString(),
  };
  if (g.id != null) row['id'] = g.id;
  return row;
}

/** Applies the rules that keep a viewing consistent: a viewing date decides its year and month. */
export function normaliseEntry(e: PlanEntry): PlanEntry {
  const out = { ...e };
  if (out.viewDate) {
    const { y, m } = parseIso(out.viewDate);
    out.year = y;
    out.month = m;
  }
  if (out.status !== 'watched') out.watchedDate = null;
  return out;
}

export function emptyEntryDraft(year: number): PlanEntryDraft {
  return {
    year, month: null, viewDate: null, groupId: null, sortOrder: 0, tmdbId: null, title: '', releaseYear: null,
    posterPath: null, status: 'planned', watchedDate: null, viewingType: 'home', isNewRelease: false,
    releaseDate: null, releaseKind: null, releaseStatus: null, releaseManual: false, notes: null, diaryId: null,
  };
}

export function emptyGroupDraft(year: number): PlanGroupDraft {
  return {
    year, homeMonth: null, sortOrder: 0, name: '', description: null, planType: null, startDate: null, endDate: null,
    releaseTmdbId: null, releaseTitle: null, releaseKind: null, releaseDate: null, releaseStatus: null,
    releaseManual: false, artworkPath: null,
  };
}

interface UndoStep {
  label: string;
  entriesBefore: PlanEntry[];
  groupsBefore: PlanGroup[];
  createdEntryIds: number[];
  createdGroupIds: number[];
  /** Extra restore step for changes outside plans and films (e.g. month themes). */
  custom?: () => Promise<void>;
}

export interface DiarySuggestion {
  entryId: number;
  diaryId: number;
  watchedDate: string;
  title: string;
}

export interface ReleaseChange {
  groupId: number;
  date: string | null;
  status: ReleaseStatus;
}

export interface Toast {
  id: number;
  message: string;
  undo: boolean;
  error?: boolean;
}

/** All planning data for the selected year, shared by every planner view. */
@Injectable({ providedIn: 'root' })
export class PlanStore {
  private readonly supabase = inject(SupabaseService);

  public readonly year = signal<number>(Number(localStorage.getItem('plan.year')) || new Date().getFullYear() + 1);
  private readonly _entries = signal<PlanEntry[]>([]);
  private readonly _groups = signal<PlanGroup[]>([]);
  private readonly _months = signal<PlanMonth[]>([]);
  public readonly months = this._months.asReadonly();
  /** False if month themes could not be loaded (e.g. the themes table is missing); everything else still works. */
  public readonly themesAvailable = signal(true);
  public readonly entries = this._entries.asReadonly();
  public readonly groups = this._groups.asReadonly();
  public readonly loading = signal(false);
  public readonly loaded = signal(false);
  public readonly error = signal('');
  public readonly saving = signal(0);

  /** Years that have any plans, for the year picker. */
  public readonly knownYears = signal<number[]>([]);

  public readonly diarySuggestions = signal<DiarySuggestion[]>([]);
  public readonly releaseChanges = signal<Map<number, ReleaseChange>>(new Map());
  public readonly toasts = signal<Toast[]>([]);

  private undoStack: UndoStep[] = [];
  private loadSeq = 0;
  private toastSeq = 0;
  private releaseCache = new Map<number, ReleaseInfo>();
  private checkedReleases = new Set<string>();

  public readonly groupById = computed(() => new Map(this._groups().map(g => [g.id, g])));

  public entriesOfGroup(groupId: number): PlanEntry[] {
    return this._entries().filter(e => e.groupId === groupId).sort((a, b) => a.sortOrder - b.sortOrder);
  }

  // ── Loading ────────────────────────────────────────────────
  public setYear(year: number) {
    if (!Number.isInteger(year) || year < 1900 || year > 2200) return;
    localStorage.setItem('plan.year', String(year));
    this.year.set(year);
    void this.load();
  }

  public async load(): Promise<void> {
    const seq = ++this.loadSeq;
    const year = this.year();
    this.loading.set(true);
    this.error.set('');
    const client = await this.supabase.getClient();
    if (!client) {
      this.error.set('Could not connect to the database.');
      this.loading.set(false);
      return;
    }
    try {
      const [g, e, years, m] = await Promise.all([
        client.from(GROUPS).select('*').eq('year', year).order('sort_order'),
        client.from(ENTRIES).select('*').eq('year', year).order('sort_order'),
        client.from(GROUPS).select('year'),
        client.from(MONTHS).select('id, year, month, theme, cover_entry_id').eq('year', year),
      ]);
      if (seq !== this.loadSeq) return;
      if (g.error) throw g.error;
      if (e.error) throw e.error;
      this._groups.set(((g.data ?? []) as GroupRow[]).map(fromGroupRow));
      this._entries.set(((e.data ?? []) as EntryRow[]).map(fromEntryRow));
      this.themesAvailable.set(!m.error);
      this._months.set(m.error ? [] : ((m.data ?? []) as { id: number; year: number; month: number; theme: string | null; cover_entry_id: number | null }[])
        .map(r => ({ id: Number(r.id), year: r.year, month: r.month, theme: r.theme, coverEntryId: r.cover_entry_id == null ? null : Number(r.cover_entry_id) })));
      const ys = new Set<number>(((years.data ?? []) as { year: number }[]).map(r => r.year));
      this.knownYears.set([...ys].sort((a, b) => a - b));
      this.loaded.set(true);
      this.diarySuggestions.set([]);
      void this.matchDiary(year);
      void this.refreshReleases(year);
    } catch (err) {
      console.warn('PlanStore: load failed', err);
      if (seq === this.loadSeq) this.error.set('Your plans could not be loaded. Check your connection and try again.');
    } finally {
      if (seq === this.loadSeq) this.loading.set(false);
    }
  }

  // ── Toasts and undo ────────────────────────────────────────
  public toast(message: string, undo = false, error = false) {
    const id = ++this.toastSeq;
    this.toasts.update(list => [...list.filter(t => !t.undo || !undo), { id, message, undo, error }].slice(-3));
    setTimeout(() => this.dismissToast(id), undo ? 8000 : 4500);
  }

  public dismissToast(id: number) {
    this.toasts.update(list => list.filter(t => t.id !== id));
  }

  public get canUndo() { return this.undoStack.length > 0; }

  private pushUndo(step: UndoStep) {
    this.undoStack.push(step);
    if (this.undoStack.length > 20) this.undoStack.shift();
    this.toast(step.label, true);
  }

  public async undo(): Promise<void> {
    const step = this.undoStack.pop();
    this.toasts.update(list => list.filter(t => !t.undo));
    if (!step) return;
    const client = await this.supabase.getClient();
    if (!client) return;
    this.saving.update(n => n + 1);
    try {
      if (step.custom) await step.custom();
      if (step.createdEntryIds.length) await client.from(ENTRIES).delete().in('id', step.createdEntryIds);
      if (step.groupsBefore.length) {
        const { error } = await client.from(GROUPS).upsert(step.groupsBefore.map(g => toGroupRow(g)));
        if (error) throw error;
      }
      if (step.entriesBefore.length) {
        const { error } = await client.from(ENTRIES).upsert(step.entriesBefore.map(e => toEntryRow(e)));
        if (error) throw error;
      }
      if (step.createdGroupIds.length) await client.from(GROUPS).delete().in('id', step.createdGroupIds);
      this.toast('Undone');
    } catch (err) {
      console.warn('PlanStore: undo failed', err);
      this.toast('Could not undo that change.', false, true);
    } finally {
      this.saving.update(n => n - 1);
      await this.load();
    }
  }

  // ── Low-level writes ───────────────────────────────────────
  private async run<T>(work: () => Promise<T>, failMessage: string): Promise<T | null> {
    this.saving.update(n => n + 1);
    try {
      return await work();
    } catch (err) {
      console.warn('PlanStore:', failMessage, err);
      this.toast(failMessage, false, true);
      void this.load();
      return null;
    } finally {
      this.saving.update(n => n - 1);
    }
  }

  /**
   * Applies changes to viewings and plans together, optimistically, with one undo step.
   * Changes to rows in other years are written but drop out of the current view.
   */
  public async apply(
    label: string | null,
    entryChanges: { id: number; patch: Partial<PlanEntry> }[],
    groupChanges: { id: number; patch: Partial<PlanGroup> }[] = [],
  ): Promise<boolean> {
    const entries = new Map(this._entries().map(e => [e.id, e]));
    const groups = new Map(this._groups().map(g => [g.id, g]));
    const beforeE: PlanEntry[] = [];
    const afterE: PlanEntry[] = [];
    for (const { id, patch } of entryChanges) {
      const cur = entries.get(id);
      if (!cur) continue;
      beforeE.push(cur);
      const next = normaliseEntry({ ...cur, ...patch });
      afterE.push(next);
      entries.set(id, next);
    }
    const beforeG: PlanGroup[] = [];
    const afterG: PlanGroup[] = [];
    for (const { id, patch } of groupChanges) {
      const cur = groups.get(id);
      if (!cur) continue;
      beforeG.push(cur);
      const next = { ...cur, ...patch };
      afterG.push(next);
      groups.set(id, next);
    }
    if (!afterE.length && !afterG.length) return true;
    const year = this.year();
    this._entries.set([...entries.values()].filter(e => e.year === year));
    this._groups.set([...groups.values()].filter(g => g.year === year));

    const ok = await this.run(async () => {
      const client = await this.supabase.getClient();
      if (!client) throw new Error('No database connection');
      if (afterG.length) {
        const { error } = await client.from(GROUPS).upsert(afterG.map(g => toGroupRow(g)));
        if (error) throw error;
      }
      if (afterE.length) {
        const { error } = await client.from(ENTRIES).upsert(afterE.map(e => toEntryRow(e)));
        if (error) throw error;
      }
      return true;
    }, 'That change could not be saved, so the planner has been reloaded.');
    if (ok && label) this.pushUndo({ label, entriesBefore: beforeE, groupsBefore: beforeG, createdEntryIds: [], createdGroupIds: [] });
    return !!ok;
  }

  public updateEntry(id: number, patch: Partial<PlanEntry>, label: string | null = null) {
    return this.apply(label, [{ id, patch }]);
  }

  public updateGroup(id: number, patch: Partial<PlanGroup>, label: string | null = null) {
    return this.apply(label, [], [{ id, patch }]);
  }

  public async addEntries(drafts: PlanEntryDraft[], label: string | null): Promise<PlanEntry[]> {
    if (!drafts.length) return [];
    const created = await this.run(async () => {
      const client = await this.supabase.getClient();
      if (!client) throw new Error('No database connection');
      const rows = drafts.map(d => toEntryRow(normaliseEntry({ ...d, id: 0, createdAt: '' }) as PlanEntryDraft));
      const { data, error } = await client.from(ENTRIES).insert(rows).select('*');
      if (error) throw error;
      return ((data ?? []) as EntryRow[]).map(fromEntryRow);
    }, 'Those films could not be added.');
    if (!created) return [];
    const year = this.year();
    this._entries.update(list => [...list, ...created.filter(e => e.year === year)]);
    if (label) this.pushUndo({ label, entriesBefore: [], groupsBefore: [], createdEntryIds: created.map(e => e.id), createdGroupIds: [] });
    void this.refreshReleases(year);
    return created;
  }

  public async createGroup(draft: PlanGroupDraft, label: string | null): Promise<PlanGroup | null> {
    const created = await this.run(async () => {
      const client = await this.supabase.getClient();
      if (!client) throw new Error('No database connection');
      const { data, error } = await client.from(GROUPS).insert(toGroupRow(draft)).select('*').single();
      if (error) throw error;
      return fromGroupRow(data as GroupRow);
    }, 'That plan could not be created.');
    if (!created) return null;
    if (created.year === this.year()) this._groups.update(list => [...list, created]);
    if (!this.knownYears().includes(created.year)) this.knownYears.update(ys => [...ys, created.year].sort((a, b) => a - b));
    if (label) this.pushUndo({ label, entriesBefore: [], groupsBefore: [], createdEntryIds: [], createdGroupIds: [created.id] });
    return created;
  }

  /** Removes viewings from the planner only — the collection and diary are never touched. */
  public async removeEntries(ids: number[], label: string): Promise<void> {
    const removed = this._entries().filter(e => ids.includes(e.id));
    if (!removed.length) return;
    this._entries.update(list => list.filter(e => !ids.includes(e.id)));
    const ok = await this.run(async () => {
      const client = await this.supabase.getClient();
      if (!client) throw new Error('No database connection');
      const { error } = await client.from(ENTRIES).delete().in('id', ids);
      if (error) throw error;
      return true;
    }, 'Those films could not be removed.');
    if (ok) this.pushUndo({ label, entriesBefore: removed, groupsBefore: [], createdEntryIds: [], createdGroupIds: [] });
  }

  /** Deletes a plan. Its films either stay in the planner as standalone viewings or are removed too. */
  public async deleteGroup(groupId: number, removeFilms: boolean): Promise<void> {
    const group = this._groups().find(g => g.id === groupId);
    if (!group) return;
    const films = this._entries().filter(e => e.groupId === groupId);
    this._groups.update(list => list.filter(g => g.id !== groupId));
    this._entries.update(list => removeFilms
      ? list.filter(e => e.groupId !== groupId)
      : list.map(e => (e.groupId === groupId ? { ...e, groupId: null } : e)));
    const ok = await this.run(async () => {
      const client = await this.supabase.getClient();
      if (!client) throw new Error('No database connection');
      if (removeFilms && films.length) {
        const { error } = await client.from(ENTRIES).delete().eq('group_id', groupId);
        if (error) throw error;
      }
      const { error } = await client.from(GROUPS).delete().eq('id', groupId);
      if (error) throw error;
      return true;
    }, 'That plan could not be deleted.');
    if (ok) {
      this.pushUndo({
        label: `Deleted “${group.name}”`, entriesBefore: films, groupsBefore: [group], createdEntryIds: [], createdGroupIds: [],
      });
    }
  }

  // ── Higher-level actions ───────────────────────────────────
  /** Next sort key at the end of a month's top level (standalone films and plans share one order). */
  public endOfMonth(month: number | null): number {
    const keys = [
      ...this._entries().filter(e => e.month === month && e.groupId == null).map(e => e.sortOrder),
      ...this._groups().filter(g => g.homeMonth === month).map(g => g.sortOrder),
    ];
    return sortBetween(keys.length ? Math.max(...keys) : null, null);
  }

  public endOfGroup(groupId: number): number {
    const keys = this._entries().filter(e => e.groupId === groupId).map(e => e.sortOrder);
    return sortBetween(keys.length ? Math.max(...keys) : null, null);
  }

  /** Moves a whole plan (and every film in it that sits in `fromMonth`, or all of them) to another month. */
  public moveGroupToMonth(groupId: number, toMonth: number | null, allFilms = true, fromMonth?: number | null, sortOrder?: number) {
    const group = this._groups().find(g => g.id === groupId);
    if (!group) return Promise.resolve(false);
    const films = this._entries().filter(e => e.groupId === groupId && (allFilms || e.month === fromMonth));
    const groupPatch: Partial<PlanGroup> = {};
    if (allFilms || fromMonth === group.homeMonth) groupPatch.homeMonth = toMonth;
    if (sortOrder != null) groupPatch.sortOrder = sortOrder;
    else if (groupPatch.homeMonth !== undefined && groupPatch.homeMonth !== group.homeMonth) groupPatch.sortOrder = this.endOfMonth(toMonth);
    return this.apply(
      `Moved “${group.name}” to ${toMonth ? monthLabel(toMonth) : 'Unscheduled'}`,
      films.map(e => ({ id: e.id, patch: this.monthPatch(e, toMonth) })),
      [{ id: groupId, patch: groupPatch }],
    );
  }

  /** Patch that moves a viewing to a month, dropping a date that no longer fits. */
  public monthPatch(e: PlanEntry, month: number | null): Partial<PlanEntry> {
    const keepDate = e.viewDate && month != null && parseIso(e.viewDate).m === month && parseIso(e.viewDate).y === e.year;
    return { month, viewDate: keepDate ? e.viewDate : null };
  }

  public moveEntriesToMonth(ids: number[], month: number | null, year?: number) {
    const targetYear = year ?? this.year();
    const changes = this._entries().filter(e => ids.includes(e.id)).map(e => {
      if (targetYear !== e.year) {
        return { id: e.id, patch: { year: targetYear, month, viewDate: null, groupId: null, sortOrder: Date.now() / 1000 } as Partial<PlanEntry> };
      }
      const patch: Partial<PlanEntry> = this.monthPatch(e, month);
      if (e.month !== month && e.groupId == null) patch.sortOrder = this.endOfMonth(month);
      return { id: e.id, patch };
    });
    const where = targetYear !== this.year() ? `${month ? monthLabel(month) + ' ' : ''}${targetYear}` : (month ? monthLabel(month) : 'Unscheduled');
    return this.apply(`Moved ${changes.length === 1 ? '1 film' : changes.length + ' films'} to ${where}`, changes);
  }

  /** Moves the planned (not watched or skipped) films of a month into the following month. */
  public moveUnfinishedOn(month: number) {
    const ids = this._entries().filter(e => e.month === month && e.status === 'planned').map(e => e.id);
    if (!ids.length) { this.toast('Nothing left to move — every film this month is done.'); return Promise.resolve(false); }
    if (month === 12) return this.moveEntriesToMonth(ids, 1, this.year() + 1);
    // Films in plans move with their plan membership kept, so a plan can span both months.
    return this.moveEntriesToMonth(ids, month + 1);
  }

  public setStatus(ids: number[], status: PlanEntry['status'], watchedDate: string | null = null) {
    const date = status === 'watched' ? (watchedDate ?? todayIso()) : null;
    const label = status === 'watched' ? 'Marked as watched' : status === 'skipped' ? 'Marked as skipped' : 'Marked as planned';
    return this.apply(`${label}${ids.length > 1 ? ` (${ids.length} films)` : ''}`,
      ids.map(id => ({ id, patch: { status, watchedDate: date } })));
  }

  /** Copies a plan and its films into another year as fresh, unwatched viewings. */
  public async duplicateGroupToYear(groupId: number, targetYear: number): Promise<boolean> {
    const group = this._groups().find(g => g.id === groupId);
    if (!group) return false;
    const films = this.entriesOfGroup(groupId);
    const draft: PlanGroupDraft = {
      ...group, year: targetYear,
      startDate: group.startDate ? shiftToYear(group.startDate, targetYear) : null,
      endDate: group.endDate ? shiftToYear(group.endDate, targetYear) : null,
    };
    delete (draft as Partial<PlanGroup>).id;
    delete (draft as Partial<PlanGroup>).createdAt;
    const created = await this.createGroup(draft, null);
    if (!created) return false;
    const drafts: PlanEntryDraft[] = films.map(e => {
      const d: PlanEntryDraft & Partial<PlanEntry> = {
        ...e, year: targetYear, groupId: created.id, status: 'planned', watchedDate: null, diaryId: null,
        viewDate: e.viewDate ? shiftToYear(e.viewDate, targetYear) : null,
      };
      delete d.id;
      delete d.createdAt;
      return d;
    });
    const client = await this.supabase.getClient();
    if (client && drafts.length) {
      const { error } = await client.from(ENTRIES).insert(drafts.map(d => toEntryRow(d)));
      if (error) { this.toast('The plan was copied but its films could not be.', false, true); return false; }
    }
    this.toast(`Copied “${group.name}” to ${targetYear}`);
    return true;
  }

  // ── Month themes ───────────────────────────────────────────
  public monthInfo(month: number): PlanMonth | null {
    return this._months().find(m => m.month === month) ?? null;
  }

  /** The poster that represents a month: the chosen film, else the first film (in plan order) with a poster. */
  public coverFor(month: number): PlanEntry | null {
    const entries = this._entries().filter(e => e.month === month);
    const chosen = this.monthInfo(month)?.coverEntryId;
    const hit = chosen != null ? entries.find(e => e.id === chosen && e.posterPath) : undefined;
    if (hit) return hit;
    const groups = this.groupById();
    const key = (e: PlanEntry) => (e.groupId != null && groups.has(e.groupId) ? groups.get(e.groupId)!.sortOrder + e.sortOrder / 1e6 : e.sortOrder);
    return [...entries].filter(e => e.posterPath).sort((a, b) => key(a) - key(b))[0] ?? null;
  }

  /** Sets (or clears) a month's theme and representative film. */
  public async setMonthTheme(month: number, theme: string | null, coverEntryId: number | null, label: string | null = 'Updated the month theme'): Promise<boolean> {
    const year = this.year();
    const before = this.monthInfo(month);
    const clean = theme?.trim() || null;
    const ok = await this.run(async () => {
      const client = await this.supabase.getClient();
      if (!client) throw new Error('No database connection');
      const row = { year, month, theme: clean, cover_entry_id: coverEntryId, updated_at: new Date().toISOString() };
      const res = before
        ? await client.from(MONTHS).update(row).eq('id', before.id).select('id').single()
        : await client.from(MONTHS).insert(row).select('id').single();
      if (res.error) throw res.error;
      const id = Number((res.data as { id: number }).id);
      this._months.update(list => [...list.filter(m => m.month !== month), { id, year, month, theme: clean, coverEntryId }]);
      return true;
    }, 'The theme could not be saved.');
    if (ok && label) {
      this.pushUndo({
        label, entriesBefore: [], groupsBefore: [], createdEntryIds: [], createdGroupIds: [],
        custom: async () => {
          const client = await this.supabase.getClient();
          if (!client) return;
          const current = this.monthInfo(month);
          if (!current) return;
          await client.from(MONTHS).update({ theme: before?.theme ?? null, cover_entry_id: before?.coverEntryId ?? null }).eq('id', current.id);
        },
      });
    }
    return !!ok;
  }

  // ── Film Diary matching ────────────────────────────────────
  /**
   * Looks for diary logs in this year that complete a planned viewing. A log only counts if it was
   * made on or after the day the viewing was planned, so earlier watches never complete a new plan.
   * Clear one-to-one matches are applied (with undo); anything ambiguous is offered instead.
   */
  public async matchDiary(year: number): Promise<void> {
    const planned = this._entries().filter(e => e.status === 'planned' && e.tmdbId != null);
    if (!planned.length) return;
    const client = await this.supabase.getClient();
    if (!client) return;
    const ids = [...new Set(planned.map(e => e.tmdbId as number))];
    const { data, error } = await client.from('film_diary')
      .select('id, watched_date, tmdb_id, name')
      .gte('watched_date', `${year}-01-01`).lte('watched_date', `${year}-12-31`)
      .in('tmdb_id', ids);
    if (error || !data || year !== this.year()) return;
    const used = new Set(this._entries().filter(e => e.diaryId != null).map(e => e.diaryId));
    const logs = (data as { id: number; watched_date: string; tmdb_id: number; name: string }[])
      .filter(d => !used.has(Number(d.id)))
      .sort((a, b) => a.watched_date.localeCompare(b.watched_date));

    const auto: { id: number; patch: Partial<PlanEntry> }[] = [];
    const offers: DiarySuggestion[] = [];
    const taken = new Set<number>();
    for (const log of logs) {
      const candidates = planned.filter(e => e.tmdbId === log.tmdb_id && !taken.has(e.id) && e.createdAt.slice(0, 10) <= log.watched_date);
      if (!candidates.length) continue;
      const sameFilmLogs = logs.filter(l => l.tmdb_id === log.tmdb_id);
      if (candidates.length === 1 && sameFilmLogs.length === 1) {
        taken.add(candidates[0].id);
        auto.push({ id: candidates[0].id, patch: { status: 'watched', watchedDate: log.watched_date, diaryId: Number(log.id) } });
      } else {
        // Ambiguous: offer the closest planned viewing (by month) for this log.
        const m = parseIso(log.watched_date).m;
        const best = [...candidates].sort((a, b) => Math.abs((a.month ?? 13) - m) - Math.abs((b.month ?? 13) - m))[0];
        if (!offers.some(o => o.entryId === best.id)) {
          offers.push({ entryId: best.id, diaryId: Number(log.id), watchedDate: log.watched_date, title: best.title });
        }
      }
    }
    if (auto.length) {
      await this.apply(`Completed ${auto.length === 1 ? '1 viewing' : auto.length + ' viewings'} from your Film Diary`, auto);
    }
    this.diarySuggestions.set(offers);
  }

  public acceptSuggestion(s: DiarySuggestion) {
    this.diarySuggestions.update(list => list.filter(x => x !== s));
    return this.updateEntry(s.entryId, { status: 'watched', watchedDate: s.watchedDate, diaryId: s.diaryId }, 'Marked as watched from your Film Diary');
  }

  public dismissSuggestion(s: DiarySuggestion) {
    this.diarySuggestions.update(list => list.filter(x => x !== s));
  }

  // ── Release dates ──────────────────────────────────────────
  public async fetchReleaseInfo(tmdbIds: number[], force = false): Promise<Map<number, ReleaseInfo>> {
    const out = new Map<number, ReleaseInfo>();
    const missing: number[] = [];
    for (const id of new Set(tmdbIds)) {
      const hit = this.releaseCache.get(id);
      if (hit && !force) out.set(id, hit);
      else missing.push(id);
    }
    if (!missing.length) return out;
    const client = await this.supabase.getClient();
    if (!client) return out;
    for (let i = 0; i < missing.length; i += 25) {
      try {
        const { data, error } = await client.functions.invoke('tmdb-poster', { body: { releaseTmdbIds: missing.slice(i, i + 25) } });
        if (error) continue;
        for (const info of ((data as { releases?: ReleaseInfo[] })?.releases ?? [])) {
          this.releaseCache.set(info.tmdbId, info);
          out.set(info.tmdbId, info);
        }
      } catch (err) {
        console.warn('PlanStore: release lookup failed', err);
      }
    }
    return out;
  }

  public async fetchUpcoming(from: string, to: string, kind: ReleaseKind, page = 1): Promise<{ releases: ReleaseInfo[]; totalPages: number } | null> {
    const client = await this.supabase.getClient();
    if (!client) return null;
    try {
      const { data, error } = await client.functions.invoke('tmdb-poster', { body: { upcoming: { from, to, kind, page } } });
      if (error) return null;
      const res = data as { releases?: ReleaseInfo[]; totalPages?: number };
      for (const info of res.releases ?? []) this.releaseCache.set(info.tmdbId, info);
      return { releases: res.releases ?? [], totalPages: res.totalPages ?? 0 };
    } catch {
      return null;
    }
  }

  /**
   * Keeps release dates current. Film release dates are refreshed quietly (they never move a
   * viewing). For plans linked to a release, a changed date is only flagged — the schedule is
   * left alone until I choose to reschedule.
   */
  public async refreshReleases(year: number): Promise<void> {
    const entries = this._entries().filter(e => e.isNewRelease && e.tmdbId != null && !e.releaseManual && !this.checkedReleases.has(`e${e.id}`));
    const groups = this._groups().filter(g => g.releaseTmdbId != null && !g.releaseManual);
    const ids = [...entries.map(e => e.tmdbId as number), ...groups.map(g => g.releaseTmdbId as number)];
    if (!ids.length) return;
    const infos = await this.fetchReleaseInfo(ids);
    if (year !== this.year()) return;

    const quiet: { id: number; patch: Partial<PlanEntry> }[] = [];
    for (const e of entries) {
      this.checkedReleases.add(`e${e.id}`);
      const info = infos.get(e.tmdbId as number);
      if (!info) continue;
      const kind: ReleaseKind = e.releaseKind ?? 'theatrical';
      const r = info[kind];
      if (r.date !== e.releaseDate || r.status !== e.releaseStatus || e.releaseKind !== kind) {
        quiet.push({ id: e.id, patch: { releaseDate: r.date, releaseStatus: r.status, releaseKind: kind } });
      }
    }
    if (quiet.length) await this.apply(null, quiet);

    const changes = new Map<number, ReleaseChange>();
    for (const g of groups) {
      const info = infos.get(g.releaseTmdbId as number);
      if (!info) continue;
      const r = info[g.releaseKind ?? 'theatrical'];
      if (r.date !== g.releaseDate) changes.set(g.id, { groupId: g.id, date: r.date, status: r.status });
      else if (r.status !== g.releaseStatus) void this.updateGroup(g.id, { releaseStatus: r.status });
    }
    this.releaseChanges.set(changes);
  }

  /** Accepts a changed release date without touching the schedule. */
  public acceptReleaseDate(groupId: number) {
    const change = this.releaseChanges().get(groupId);
    if (!change) return;
    this.clearReleaseChange(groupId);
    void this.updateGroup(groupId, { releaseDate: change.date, releaseStatus: change.status }, 'Updated the release date');
  }

  public clearReleaseChange(groupId: number) {
    this.releaseChanges.update(m => { const n = new Map(m); n.delete(groupId); return n; });
  }
}

function monthLabel(m: number): string {
  return ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'][m - 1];
}
