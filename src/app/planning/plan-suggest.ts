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
      continue;
    }

    // Already in the right month: suggest days in the run-up for films without a date.
    const undated = planned.filter(e => !e.viewDate);
    const needsReleaseDay = !!releaseFilm && !releaseFilm.viewDate && g.releaseKind !== 'physical';
    if (!undated.length && !needsReleaseDay) continue;
    const startMonth = Math.min(...planned.map(e => e.month ?? ideal), ideal);
    let start = isoDate(year, Math.max(1, startMonth), 1);
    if (start < today) start = today;
    const end = addDays(g.releaseDate, -1);
    if (undated.length && end < start) continue;
    const dates = spreadDates(start, end, undated.length);
    const changes: { id: number; patch: Partial<PlanEntry> }[] = undated.map((e, i) => ({ id: e.id, patch: { viewDate: dates[i] } }));
    if (needsReleaseDay && releaseFilm) changes.push({ id: releaseFilm.id, patch: { viewDate: g.releaseDate, viewingType: 'cinema' } });
    const span = undated.length ? `${formatDate(dates[0])} – ${formatDate(dates[dates.length - 1])}` : '';
    out.push({
      id: `schedule:${g.id}:${g.releaseDate}:${undated.length}:${needsReleaseDay}`,
      kind: 'schedule',
      title: undated.length
        ? `Spread the ${undated.length} “${g.name}” films over ${span}`
        : `Watch ${g.releaseTitle} at the cinema on ${formatDate(g.releaseDate, { weekday: true })}`,
      reason: `In order, finishing before ${g.releaseTitle} (${relLabel(g)})${needsReleaseDay && undated.length ? `, then ${g.releaseTitle} at the cinema on release day` : ''}.`,
      months: [...new Set(changes.map(c => parseIso(c.patch.viewDate as string).m))],
      accept: () => store.apply(`Scheduled “${g.name}”`, changes),
      edit: () => ui.scheduleOpen.set({ groupId: g.id }),
    });
  }

  // New releases planned on their own: pencil in release day.
  for (const e of entries) {
    if (e.groupId != null || !e.isNewRelease || e.status !== 'planned' || e.viewDate) continue;
    if (!e.releaseDate || !inYear(e.releaseDate) || e.releaseDate < today || e.releaseKind === 'physical') continue;
    out.push({
      id: `release-day:${e.id}:${e.releaseDate}`,
      kind: 'release-day',
      title: `See ${e.title} on release day`,
      reason: `It’s ${relLabel(e)}. Pencil it in at the cinema on ${formatDate(e.releaseDate, { weekday: true })}.`,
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

