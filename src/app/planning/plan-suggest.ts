import { Component, computed, inject, input, signal } from '@angular/core';
import {
  MONTHS, PlanEntry, PlanGroup, PlanMonth, addDays, formatDate, isoDate, parseIso, spreadDates, todayIso,
} from './plan-model';
import { PlanStore } from './plan-store.service';
import { PlanUi } from './plan-ui.service';

/** A proposed change to the plan. Nothing is saved until it is accepted. */
export interface Suggestion {
  id: string;
  kind: 'move' | 'schedule' | 'release-day' | 'theme' | 'theme-match';
  /** The dates this suggestion would set, for a quick look before accepting. */
  preview?: { title: string; date: string; cinema?: boolean }[];
  title: string;
  reason: string;
  months: number[];
  accept: () => Promise<unknown>;
  edit: () => void;
}

interface Ctx { year: number; today: string; store: PlanStore; ui: PlanUi }

function relLabel(g: { releaseKind: string | null; releaseDate: string | null; releaseStatus: string | null }): string {
  const kind = g.releaseKind === 'physical' ? 'on Blu-ray' : 'in cinemas';
  const prov = g.releaseStatus === 'confirmed' ? '' : ', provisional';
  return `${kind} ${formatDate(g.releaseDate, { year: false })}${prov}`;
}

/** The month a franchise run-up should sit in: the release month if the film lands mid/late month, else the month before. */
function leadInMonth(releaseDate: string): number {
  const { m, d } = parseIso(releaseDate);
  return d >= 15 ? m : m - 1;
}

/**
 * Works out schedule suggestions from release dates and month themes.
 * Pure: reads the plan and returns proposals; callers decide what (if anything) to apply.
 */
export function buildSuggestions(entries: PlanEntry[], groups: PlanGroup[], months: PlanMonth[], ctx: Ctx): Suggestion[] {
  const { year, today, store, ui } = ctx;
  const out: Suggestion[] = [];
  const inYear = (iso: string | null) => !!iso && parseIso(iso).y === year;

  for (const g of groups) {
    if (!g.releaseDate || !inYear(g.releaseDate) || g.releaseDate < today) continue;
    const films = entries.filter(e => e.groupId === g.id);
    const lead = films.filter(e => e.tmdbId !== g.releaseTmdbId);
    const planned = lead.filter(e => e.status === 'planned');
    const releaseFilm = films.find(e => g.releaseTmdbId != null && e.tmdbId === g.releaseTmdbId && e.status === 'planned') ?? null;
    if (!planned.length && !releaseFilm) continue;
    const relMonth = parseIso(g.releaseDate).m;
    const ideal = leadInMonth(g.releaseDate);
    const leadMonths = new Set(planned.map(e => e.month));
    const after = planned.some(e => e.month != null && e.month > relMonth);
    const farBefore = planned.some(e => e.month != null && e.month < ideal - 1);
    const undecided = planned.some(e => e.month == null);

    if (ideal >= 1 && (after || farBefore || undecided) && !(leadMonths.size === 1 && leadMonths.has(ideal))) {
      out.push({
        id: `move:${g.id}:${g.releaseDate}:${ideal}`,
        kind: 'move',
        title: `Move “${g.name}” to ${MONTHS[ideal - 1]}`,
        reason: after
          ? `It’s planned after ${g.releaseTitle} comes out (${relLabel(g)}). Watching it in ${MONTHS[ideal - 1]} leads straight into the release.`
          : `${g.releaseTitle} is ${relLabel(g)}, so ${MONTHS[ideal - 1]} is the natural run-up month.`,
        months: [ideal],
        accept: () => store.moveGroupToMonth(g.id, ideal, true),
        edit: () => ui.moveOpen.set({ kind: 'group', id: g.id, fromMonth: g.homeMonth }),
      });
    }
  }

  out.push(...monthSchedules(entries, groups, months, ctx));

  // New releases planned on their own: pencil in release day.
  for (const e of entries) {
    if (!e.isNewRelease || e.status !== 'planned' || e.viewDate) continue;
    if (!e.releaseDate || !inYear(e.releaseDate) || e.releaseDate < today || e.releaseKind === 'physical') continue;
    // Films in plans are scheduled with their month, unless they come out in a different month.
    if (e.groupId != null && e.month === parseIso(e.releaseDate).m) continue;
    out.push({
      id: `release-day:${e.id}:${e.releaseDate}`,
      kind: 'release-day',
      title: `See ${e.title} on release day`,
      reason: e.month != null && e.month !== parseIso(e.releaseDate).m
        ? `It’s in ${MONTHS[e.month - 1]} but isn’t out until ${formatDate(e.releaseDate)} (${relLabel(e)}). Accepting moves it to release day at the cinema.`
        : `It’s ${relLabel(e)}. Pencil it in at the cinema on ${formatDate(e.releaseDate, { weekday: true })}.`,
      months: [parseIso(e.releaseDate).m],
      accept: () => store.updateEntry(e.id, { viewDate: e.releaseDate, viewingType: 'cinema' }, `Scheduled ${e.title}`),
      edit: () => ui.entryOpen.set(e.id),
    });
  }

  // Themes: offer one for months that have plans but no theme, and match themed months to plans elsewhere.
  for (let m = 1; m <= 12; m++) {
    const info = months.find(x => x.month === m);
    const theme = info?.theme?.trim() ?? '';
    const monthGroups = groups.filter(g => g.homeMonth === m).sort((a, b) => a.sortOrder - b.sortOrder);
    if (!theme && monthGroups.length && store.themesAvailable()) {
      const names = monthGroups.map(g => g.name);
      // Plans like "Horrorfest: Insidious" and "Horrorfest: The Conjuring" share a theme name.
      const prefixes = new Set(names.map(n => n.split(':')[0].trim()));
      const proposal = prefixes.size === 1 && names.every(n => n.includes(':'))
        ? [...prefixes][0]
        : names.length <= 2 ? names.join(' & ') : `${names[0]} & more`;
      out.push({
        id: `theme:${m}:${proposal}`,
        kind: 'theme',
        title: `Theme ${MONTHS[m - 1]} as “${proposal}”`,
        reason: `Based on the ${names.length === 1 ? 'plan' : 'plans'} already in ${MONTHS[m - 1]}: ${names.join(', ')}.`,
        months: [m],
        accept: () => store.setMonthTheme(m, proposal, info?.coverEntryId ?? null, `Set ${MONTHS[m - 1]}’s theme`),
        edit: () => { ui.themeEdit.set(m); ui.themeDraft.set(proposal); },
      });
    }
    if (theme.length >= 4) {
      const t = theme.toLowerCase();
      for (const g of groups) {
        if (g.homeMonth === m) continue;
        const n = g.name.toLowerCase();
        if (!(n.includes(t) || t.includes(n)) || n.length < 4) continue;
        out.push({
          id: `theme-match:${m}:${g.id}`,
          kind: 'theme-match',
          title: `Move “${g.name}” into ${MONTHS[m - 1]}`,
          reason: `${MONTHS[m - 1]}’s theme is “${theme}”, but this plan is in ${g.homeMonth ? MONTHS[g.homeMonth - 1] : 'no month'}.`,
          months: [m],
          accept: () => store.moveGroupToMonth(g.id, m, true),
          edit: () => ui.moveOpen.set({ kind: 'group', id: g.id, fromMonth: g.homeMonth }),
        });
      }
    }
  }
  return out;
}


// ── Month schedules ──────────────────────────────────────────
const WEEKEND = new Set([5, 6, 0]); // Fri, Sat, Sun

function dayOfWeek(iso: string): number {
  const { y, m, d } = parseIso(iso);
  return new Date(y, m - 1, d).getDay();
}

function datesBetween(start: string, end: string): string[] {
  const out: string[] = [];
  for (let d = start; d <= end; d = addDays(d, 1)) out.push(d);
  return out;
}

function evenly<T>(items: T[], n: number): T[] {
  if (n >= items.length) return items.slice();
  if (n <= 0) return [];
  if (n === 1) return [items[Math.floor((items.length - 1) / 2)]];
  return Array.from({ length: n }, (_, i) => items[Math.round((i * (items.length - 1)) / (n - 1))]);
}

/**
 * Picks n viewing days in [start, end], avoiding days already used. Weekends (Fri–Sun) come first, spread
 * evenly; weekday evenings fill in when there are more films than weekends; a second film on a Saturday or
 * Sunday only when the month is fuller than its days.
 */
function pickDays(start: string, end: string, n: number, used: Set<string>): string[] {
  if (n <= 0 || end < start) return [];
  const free = datesBetween(start, end).filter(d => !used.has(d));
  const weekend = free.filter(d => WEEKEND.has(dayOfWeek(d)));
  const weekday = free.filter(d => !WEEKEND.has(dayOfWeek(d)));
  let picks: string[];
  if (n <= weekend.length) picks = evenly(weekend, n);
  else if (n <= free.length) picks = [...weekend, ...evenly(weekday, n - weekend.length)];
  else {
    const doubles = free.filter(d => dayOfWeek(d) === 6 || dayOfWeek(d) === 0);
    picks = [...free, ...evenly(doubles.length ? doubles : free, n - free.length)];
  }
  return picks.sort().slice(0, n);
}

/** One suggestion per month: a relaxed schedule for its undated films, in plan order, finishing before any release. */
function monthSchedules(entries: PlanEntry[], groups: PlanGroup[], months: PlanMonth[], ctx: Ctx): Suggestion[] {
  const { year, today, store, ui } = ctx;
  const groupMap = new Map(groups.map(g => [g.id, g]));
  const out: Suggestion[] = [];
  for (let m = 1; m <= 12; m++) {
    const monthStart = isoDate(year, m, 1);
    const monthEnd = isoDate(year, m, new Date(year, m, 0).getDate());
    if (monthEnd < today) continue;
    const start = monthStart < today ? today : monthStart;
    const inMonth = entries.filter(e => e.month === m && e.status === 'planned');
    const undated = inMonth.filter(e => !e.viewDate);
    if (undated.length < 2) continue;

    const used = new Set(entries.filter(e => e.viewDate).map(e => e.viewDate as string));
    const key = (e: PlanEntry) => {
      const g = e.groupId != null ? groupMap.get(e.groupId) : undefined;
      return g ? g.sortOrder + e.sortOrder / 1e6 : e.sortOrder;
    };
    // A new film can't be watched before it comes out: leave out ones released after this month.
    const notOutYet = undated.filter(e => e.isNewRelease && (!e.releaseDate || e.releaseDate > monthEnd));
    const ordered = [...undated].filter(e => !notOutYet.includes(e)).sort((a, b) => key(a) - key(b));
    const plan: { e: PlanEntry; date: string; cinema?: boolean }[] = [];
    const notes: string[] = [];

    // Plans whose new film comes out this month: the run-up goes before release day, the new film on the day.
    const releasing = groups
      .filter(g => g.releaseDate && parseIso(g.releaseDate).y === year && parseIso(g.releaseDate).m === m && g.releaseDate >= start)
      .sort((a, b) => (a.releaseDate as string).localeCompare(b.releaseDate as string));
    const handled = new Set<number>();
    for (const g of releasing) {
      const rel = g.releaseDate as string;
      const films = ordered.filter(e => e.groupId === g.id);
      if (!films.length) continue; // this plan's films are in another month
      const releaseFilm = films.find(e => g.releaseTmdbId != null && e.tmdbId === g.releaseTmdbId);
      const lead = films.filter(e => e !== releaseFilm);
      const days = pickDays(start, addDays(rel, -1), lead.length, used);
      lead.forEach((e, i) => { if (days[i]) { plan.push({ e, date: days[i] }); used.add(days[i]); handled.add(e.id); } });
      if (releaseFilm && g.releaseKind !== 'physical') {
        plan.push({ e: releaseFilm, date: rel, cinema: true });
        used.add(rel);
        handled.add(releaseFilm.id);
      }
      if (releaseFilm && g.releaseKind !== 'physical') notes.push(`${g.releaseTitle} on release day (${formatDate(rel)}${g.releaseStatus === 'confirmed' ? '' : ', provisional'})`);
      else if (lead.length) notes.push(`finishes “${g.name}” before ${g.releaseTitle} (${formatDate(rel)})`);
    }

    // New releases on their own this month: release day at the cinema.
    for (const e of ordered) {
      if (handled.has(e.id) || !e.isNewRelease || !e.releaseDate || e.releaseKind === 'physical') continue;
      if (parseIso(e.releaseDate).y !== year || parseIso(e.releaseDate).m !== m || e.releaseDate < start) continue;
      plan.push({ e, date: e.releaseDate, cinema: true });
      used.add(e.releaseDate);
      handled.add(e.id);
    }

    // Disc releases (and other new films) this month: on or after their release date.
    for (const e of ordered) {
      if (handled.has(e.id) || !e.isNewRelease || !e.releaseDate || e.releaseDate <= start) continue;
      const day = pickDays(e.releaseDate, monthEnd, 1, used)[0];
      if (day) { plan.push({ e, date: day }); used.add(day); }
      handled.add(e.id);
    }

    const rest = ordered.filter(e => !handled.has(e.id));
    const days = pickDays(start, monthEnd, rest.length, used);
    rest.forEach((e, i) => { if (days[i]) plan.push({ e, date: days[i] }); });
    for (const e of notOutYet) notes.push(`${e.title} left out — ${e.releaseDate ? `not out until ${formatDate(e.releaseDate)}` : 'release date unknown'}`);
    if (plan.length < 2) continue;

    plan.sort((a, b) => a.date.localeCompare(b.date));
    const theme = months.find(x => x.month === m)?.theme?.trim();
    const weekendShare = plan.filter(p => WEEKEND.has(dayOfWeek(p.date))).length;
    const label = theme ? `“${theme}”` : MONTHS[m - 1];
    const changes = plan.map(p => ({ id: p.e.id, patch: { viewDate: p.date, ...(p.cinema ? { viewingType: 'cinema' as const } : {}) } as Partial<PlanEntry> }));
    const ids = plan.map(p => p.e.id);
    out.push({
      id: `month:${year}-${m}:${plan.map(p => p.e.id + '@' + p.date).join(',')}`,
      kind: 'schedule',
      title: `${theme ? `Schedule ${MONTHS[m - 1]}’s ${label}` : `Schedule ${MONTHS[m - 1]}`}: ${plan.length} films, ${formatDate(plan[0].date)} – ${formatDate(plan[plan.length - 1].date)}`,
      reason: [
        'Keeps your viewing order',
        weekendShare === plan.length ? 'all on Friday–Sunday' : `${weekendShare} of ${plan.length} on Friday–Sunday, the rest on weekday evenings`,
        ...notes,
      ].join(' · ') + '.',
      months: [m],
      preview: plan.map(p => ({ title: p.e.title, date: p.date, cinema: p.cinema })),
      accept: () => store.apply(`Scheduled ${MONTHS[m - 1]}`, changes),
      edit: () => ui.scheduleOpen.set({ entryIds: ids }),
    });
  }
  return out;
}

/** Secondary panel listing suggestions to accept, edit or dismiss. */
@Component({
  selector: 'pl-suggestions',
  standalone: true,
  template: `
    @if (visible().length) {
      <section class="pl-suggest" [class.is-open]="open()" aria-label="Suggested planning">
        <button type="button" class="pl-suggest__head" (click)="open.set(!open())" [attr.aria-expanded]="open()">
          <i class="pi pi-lightbulb" aria-hidden="true"></i>
          <span class="pl-suggest__title">Suggestions</span>
          <span class="pl-count">{{ visible().length }}</span>
          <span class="pl-muted pl-suggest__hint">Based on release dates and themes — nothing changes unless you accept.</span>
          <i class="pi" [class.pi-chevron-down]="!open()" [class.pi-chevron-up]="open()" aria-hidden="true"></i>
        </button>
        @if (open()) {
          <ul class="pl-suggest__list">
            @for (s of shown(); track s.id) {
              <li class="pl-suggest__item">
                <div class="pl-suggest__text">
                  <strong>{{ s.title }}</strong>
                  <span>{{ s.reason }}</span>
                  @if (s.preview?.length) {
                    <button type="button" class="pl-link-btn pl-suggest__peek" (click)="togglePeek(s.id)" [attr.aria-expanded]="peek() === s.id">
                      {{ peek() === s.id ? 'Hide dates' : 'See the dates' }}
                    </button>
                    @if (peek() === s.id) {
                      <ol class="pl-suggest__dates">
                        @for (p of s.preview; track $index) {
                          <li><span class="pl-suggest__day">{{ day(p.date) }}</span><span>{{ p.title }}</span>@if (p.cinema) { <i class="pi pi-ticket" aria-label="cinema"></i> }</li>
                        }
                      </ol>
                    }
                  }
                </div>
                <div class="pl-suggest__actions">
                  <button type="button" class="pl-btn pl-btn--small pl-btn--primary" (click)="accept(s)" [disabled]="busy() === s.id">Accept</button>
                  <button type="button" class="pl-btn pl-btn--small" (click)="s.edit()">Edit</button>
                  <button type="button" class="pl-btn pl-btn--small pl-btn--ghost" (click)="dismiss(s)">Dismiss</button>
                </div>
              </li>
            }
          </ul>
          @if (visible().length > shown().length) {
            <button type="button" class="pl-link-btn pl-suggest__more" (click)="all.set(true)">Show {{ visible().length - shown().length }} more</button>
          }
        }
      </section>
    }
  `,
})
export class PlanSuggestionsComponent {
  private readonly store = inject(PlanStore);
  private readonly ui = inject(PlanUi);
  /** Only show suggestions touching this month (monthly planner); all when null. */
  public readonly month = input<number | null>(null);

  public readonly open = signal(true);
  public readonly all = signal(false);
  public readonly busy = signal<string | null>(null);
  public readonly peek = signal<string | null>(null);

  public togglePeek(id: string) { this.peek.set(this.peek() === id ? null : id); }
  public day(iso: string) { return formatDate(iso, { weekday: true }); }
  private readonly dismissed = signal<Set<string>>(new Set());

  constructor() {
    this.dismissed.set(new Set(JSON.parse(localStorage.getItem(this.key()) || '[]')));
  }

  private key() { return 'plan.dismissedSuggestions'; }

  public readonly visible = computed(() => {
    const list = buildSuggestions(this.store.entries(), this.store.groups(), this.store.months(), {
      year: this.store.year(), today: todayIso(), store: this.store, ui: this.ui,
    });
    const gone = this.dismissed();
    const m = this.month();
    return list.filter(s => !gone.has(s.id) && (m == null || s.months.includes(m)));
  });

  public readonly shown = computed(() => (this.all() ? this.visible() : this.visible().slice(0, 3)));

  public async accept(s: Suggestion) {
    this.busy.set(s.id);
    await s.accept();
    this.busy.set(null);
  }

  public dismiss(s: Suggestion) {
    this.dismissed.update(set => new Set(set).add(s.id));
    localStorage.setItem(this.key(), JSON.stringify([...this.dismissed()]));
  }
}

