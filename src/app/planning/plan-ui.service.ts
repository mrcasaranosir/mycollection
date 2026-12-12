import { Injectable, computed, inject, signal } from '@angular/core';
import { CalView, PlanEntry, PlanGroup, PlanView, SortMode, ReleaseInfo, parseIso, todayIso } from './plan-model';
import { PlanStore } from './plan-store.service';

export type StatusFilter = 'all' | 'incomplete' | 'completed' | 'unscheduled';
export type TypeFilter = 'all' | 'home' | 'cinema' | 'new';

export interface AddPreset {
  month?: number | null;
  date?: string | null;
  groupId?: number | null;
  release?: ReleaseInfo | null;
  releaseKind?: 'theatrical' | 'physical';
}

export interface ConfirmRequest {
  title: string;
  message: string;
  actions: { label: string; tone?: 'danger' | 'primary'; run: () => void }[];
}

export type MoveTarget = { kind: 'entries'; ids: number[] } | { kind: 'group'; id: number; fromMonth: number | null };

function readView(): PlanView {
  const v = localStorage.getItem('plan.view');
  if (v === 'overview') return 'calendar';
  return v === 'calendar' || v === 'plans' ? v : 'list';
}

function readBool(key: string, fallback: boolean): boolean {
  const v = localStorage.getItem(key);
  return v == null ? fallback : v === '1';
}

/** View state shared by the planner pages: filters, which dialog is open, selection. */
@Injectable({ providedIn: 'root' })
export class PlanUi {
  private readonly store = inject(PlanStore);

  public readonly view = signal<PlanView>(readView());
  /** Calendar sub-view: the whole year, or one month's planner. */
  public readonly calView = signal<CalView>(localStorage.getItem('plan.calView') === 'month' || localStorage.getItem('plan.view') === 'calendar' && !localStorage.getItem('plan.calView') ? 'month' : 'year');
  /** Month whose theme is being edited. */
  public readonly themeEdit = signal<number | null>(null);
  /** Text to start the theme editor with (e.g. from a suggestion); null = the saved theme. */
  public readonly themeDraft = signal<string | null>(null);
  /** Month shown by the calendar (1-12). */
  /** Touch screens (phones, tablets): no drag-and-drop, so tapping and scrolling never move anything. */
  public readonly touch = window.matchMedia('(hover: none), (pointer: coarse)').matches;
  /** Month shown by the monthly planner, remembered separately for each planning year. */
  private readonly calMonths = signal<Record<string, number>>(JSON.parse(localStorage.getItem('plan.calMonths') || '{}'));
  public readonly calMonth = computed(() => {
    const year = this.store.year();
    const saved = this.calMonths()[String(year)];
    if (saved >= 1 && saved <= 12) return saved;
    const now = new Date();
    // This year: the current month. Any other year: January.
    return year === now.getFullYear() ? now.getMonth() + 1 : 1;
  });
  public readonly calMode = signal<'grid' | 'agenda'>((localStorage.getItem('plan.calMode') as 'grid' | 'agenda') || 'grid');

  public readonly search = signal('');
  public readonly statusFilter = signal<StatusFilter>('all');
  public readonly typeFilter = signal<TypeFilter>('all');
  public readonly showCompleted = signal(readBool('plan.showCompleted', true));
  public readonly showPosters = signal(readBool('plan.posters', true));
  public readonly sort = signal<SortMode>((localStorage.getItem('plan.sort') as SortMode) || 'manual');

  public readonly collapsedMonths = signal<Set<number>>(new Set());
  public readonly collapsedGroups = signal<Set<string>>(new Set(JSON.parse(localStorage.getItem('plan.collapsedGroups') || '[]')));

  public readonly selecting = signal(false);
  public readonly selected = signal<Set<number>>(new Set());

  // Dialogs
  public readonly addOpen = signal<AddPreset | null>(null);
  public readonly entryOpen = signal<number | null>(null);
  public readonly groupEdit = signal<{ id: number | null; preset?: Partial<PlanGroup> } | null>(null);
  public readonly moveOpen = signal<MoveTarget | null>(null);
  public readonly scheduleOpen = signal<{ groupId?: number; entryIds?: number[] } | null>(null);
  public readonly duplicateOpen = signal<number | null>(null);
  public readonly confirm = signal<ConfirmRequest | null>(null);

  public readonly filtersActive = computed(() =>
    !!this.search().trim() || this.statusFilter() !== 'all' || this.typeFilter() !== 'all' || !this.showCompleted());

  public setView(v: PlanView) {
    this.view.set(v);
    localStorage.setItem('plan.view', v);
  }

  /** Opens the monthly planner for a month. */
  public openCalendar(month: number) {
    this.setCalMonth(month);
    this.setCalView('month');
    this.setView('calendar');
    window.scrollTo({ top: 0 });
  }

  public setCalView(v: CalView) {
    this.calView.set(v);
    localStorage.setItem('plan.calView', v);
  }

  public setCalMonth(m: number) {
    this.calMonths.update(map => ({ ...map, [String(this.store.year())]: m }));
    localStorage.setItem('plan.calMonths', JSON.stringify(this.calMonths()));
    localStorage.removeItem('plan.calMonth');
  }

  public setCalMode(mode: 'grid' | 'agenda') {
    this.calMode.set(mode);
    localStorage.setItem('plan.calMode', mode);
  }

  public setSort(s: SortMode) { this.sort.set(s); localStorage.setItem('plan.sort', s); }
  public setShowPosters(v: boolean) { this.showPosters.set(v); localStorage.setItem('plan.posters', v ? '1' : '0'); }
  public setShowCompleted(v: boolean) { this.showCompleted.set(v); localStorage.setItem('plan.showCompleted', v ? '1' : '0'); }

  public clearFilters() {
    this.search.set('');
    this.statusFilter.set('all');
    this.typeFilter.set('all');
    this.setShowCompleted(true);
  }

  /** Whether a viewing passes the search and filters. */
  public matches(e: PlanEntry, group?: PlanGroup | null): boolean {
    const done = e.status !== 'planned';
    if (!this.showCompleted() && done) return false;
    switch (this.statusFilter()) {
      case 'completed': if (!done) return false; break;
      case 'incomplete': if (done) return false; break;
      case 'unscheduled': if (e.viewDate) return false; break;
    }
    switch (this.typeFilter()) {
      case 'home': if (e.viewingType !== 'home') return false; break;
      case 'cinema': if (e.viewingType !== 'cinema') return false; break;
      case 'new': if (!e.isNewRelease) return false; break;
    }
    const q = this.search().trim().toLowerCase();
    if (q) {
      const hay = `${e.title} ${e.releaseYear ?? ''} ${e.notes ?? ''} ${group?.name ?? ''}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  }

  public toggleMonth(m: number) {
    this.collapsedMonths.update(s => { const n = new Set(s); n.has(m) ? n.delete(m) : n.add(m); return n; });
  }

  public setAllMonths(collapsed: boolean) {
    this.collapsedMonths.set(collapsed ? new Set([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]) : new Set());
    if (!collapsed) this.collapsedGroups.set(new Set());
    if (!collapsed) localStorage.setItem('plan.collapsedGroups', '[]');
  }

  /** Groups are collapsed per month segment, keyed "groupId:month". */
  public isGroupCollapsed(groupId: number, month: number | null): boolean {
    return this.collapsedGroups().has(`${groupId}:${month ?? 0}`);
  }

  public toggleGroup(groupId: number, month: number | null) {
    const key = `${groupId}:${month ?? 0}`;
    this.collapsedGroups.update(s => { const n = new Set(s); n.has(key) ? n.delete(key) : n.add(key); return n; });
    localStorage.setItem('plan.collapsedGroups', JSON.stringify([...this.collapsedGroups()]));
  }

  // Bulk selection
  public toggleSelecting() {
    this.selecting.update(v => !v);
    this.selected.set(new Set());
  }

  public toggleSelected(id: number) {
    this.selected.update(s => { const n = new Set(s); n.has(id) ? n.delete(id) : n.add(id); return n; });
  }

  public selectMany(ids: number[], on: boolean) {
    this.selected.update(s => { const n = new Set(s); for (const id of ids) on ? n.add(id) : n.delete(id); return n; });
  }

  public endSelection() {
    this.selecting.set(false);
    this.selected.set(new Set());
  }

  public openAdd(preset: AddPreset = {}) { this.addOpen.set(preset); }

  /** Default month for a new viewing: the calendar month, or this month when planning the current year. */
  public defaultMonth(): number | null {
    if (this.view() === 'calendar') return this.calMonth();
    const t = parseIso(todayIso());
    return this.store.year() === t.y ? t.m : null;
  }
}
