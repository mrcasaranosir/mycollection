import { Component, computed, inject } from '@angular/core';
import { MONTHS, PlanEntry, Progress, formatDate, parseIso, posterUrl, progressOf, releaseKindLabel } from './plan-model';
import { PlanStore } from './plan-store.service';
import { PlanUi } from './plan-ui.service';
import { PlanProgressComponent } from './plan-shared';

interface ReleaseNote { title: string; date: string; label: string; provisional: boolean }

interface MonthCard {
  month: number;
  name: string;
  progress: Progress;
  posters: { src: string; title: string; done: boolean }[];
  more: number;
  plans: string[];
  morePlans: number;
  releases: ReleaseNote[];
  empty: boolean;
  isCurrent: boolean;
}

const POSTERS_PER_CARD = 6;

@Component({
  selector: 'pl-overview',
  standalone: true,
  imports: [PlanProgressComponent],
  template: `
    <div class="pl-overview">
      @for (c of cards(); track c.month) {
        <button type="button" class="pl-ocard" [class.is-empty]="c.empty" [class.is-current]="c.isCurrent" (click)="ui.openCalendar(c.month)"
                [attr.aria-label]="c.name + ': ' + (c.empty ? 'unplanned' : c.progress.total + ' films planned') + '. Open calendar'">
          <div class="pl-ocard__head">
            <span class="pl-ocard__name">{{ c.name }}</span>
            @if (c.empty) {
              <span class="pl-pill pl-pill--muted">Unplanned</span>
            } @else {
              <span class="pl-ocard__counts">{{ c.progress.total }} {{ c.progress.total === 1 ? 'film' : 'films' }} · {{ c.progress.watched + c.progress.skipped }} done</span>
            }
          </div>
          @if (!c.empty) { <pl-progress [p]="c.progress" [thin]="true" /> }

          @if (c.posters.length) {
            <div class="pl-ocard__posters">
              @for (p of c.posters; track $index) {
                <img [src]="p.src" [alt]="p.title" [title]="p.title" [class.is-done]="p.done" loading="lazy" />
              }
              @if (c.more > 0) { <span class="pl-ocard__more">+{{ c.more }}</span> }
            </div>
          } @else if (!c.empty) {
            <div class="pl-ocard__noposters">Plans set up — no films added yet</div>
          } @else {
            <div class="pl-ocard__noposters">Nothing planned yet</div>
          }

          @if (c.plans.length) {
            <div class="pl-ocard__plans">
              @for (p of c.plans; track p) { <span class="pl-chip">{{ p }}</span> }
              @if (c.morePlans > 0) { <span class="pl-chip pl-chip--muted">+{{ c.morePlans }} more</span> }
            </div>
          }

          @if (c.releases.length) {
            <ul class="pl-ocard__releases">
              @for (r of c.releases; track r.title + r.date) {
                <li><i class="pi pi-ticket"></i><span class="pl-ocard__rtitle">{{ r.title }}</span><span class="pl-ocard__rdate">{{ r.label }} {{ fmt(r.date) }}@if (r.provisional) {<em>*</em>}</span></li>
              }
            </ul>
          }
        </button>
      }
    </div>
    @if (hasProvisional()) { <p class="pl-hint pl-hint--foot">* Provisional release date.</p> }
    @if (unscheduledCount() > 0) {
      <p class="pl-hint pl-hint--foot"><i class="pi pi-inbox"></i>{{ unscheduledCount() }} {{ unscheduledCount() === 1 ? 'film is' : 'films are' }} in {{ store.year() }} without a month yet —
        <button type="button" class="pl-link-btn" (click)="ui.setView('list')">see the Yearly List</button>.</p>
    }
  `,
})
export class PlanOverviewComponent {
  public readonly store = inject(PlanStore);
  public readonly ui = inject(PlanUi);

  public readonly unscheduledCount = computed(() => this.store.entries().filter(e => e.month == null).length);

  public readonly cards = computed<MonthCard[]>(() => {
    const entries = this.store.entries();
    const groups = this.store.groups();
    const groupMap = this.store.groupById();
    const year = this.store.year();
    const now = new Date();
    return MONTHS.map((name, i) => {
      const month = i + 1;
      const inMonth = entries.filter(e => e.month === month).sort((a, b) => keyOf(a, groupMap) - keyOf(b, groupMap));
      const withPoster = inMonth.filter(e => e.posterPath);
      // Representative selection: the first film of each plan first, then everything else in order.
      const firsts = new Set<number>();
      const seenGroups = new Set<number | null>();
      for (const e of withPoster) {
        const g = e.groupId ?? -e.id;
        if (!seenGroups.has(g)) { seenGroups.add(g); firsts.add(e.id); }
      }
      const ordered = [...withPoster.filter(e => firsts.has(e.id)), ...withPoster.filter(e => !firsts.has(e.id))];
      const picks = ordered.slice(0, POSTERS_PER_CARD);
      const planNames = [...new Set([
        ...groups.filter(g => g.homeMonth === month).sort((a, b) => a.sortOrder - b.sortOrder).map(g => g.name),
        ...inMonth.filter(e => e.groupId != null && groupMap.has(e.groupId)).map(e => groupMap.get(e.groupId as number)!.name),
      ])];

      const releases: ReleaseNote[] = [];
      for (const e of entries) {
        if (e.isNewRelease && e.releaseDate && parseIso(e.releaseDate).y === year && parseIso(e.releaseDate).m === month) {
          releases.push({ title: e.title, date: e.releaseDate, label: releaseKindLabel(e.releaseKind), provisional: e.releaseStatus !== 'confirmed' });
        }
      }
      for (const g of groups) {
        if (g.releaseTitle && g.releaseDate && parseIso(g.releaseDate).y === year && parseIso(g.releaseDate).m === month
          && !releases.some(r => r.title === g.releaseTitle)) {
          releases.push({ title: g.releaseTitle, date: g.releaseDate, label: releaseKindLabel(g.releaseKind), provisional: g.releaseStatus !== 'confirmed' });
        }
      }
      releases.sort((a, b) => a.date.localeCompare(b.date));

      return {
        month, name, progress: progressOf(inMonth),
        posters: picks.map(e => ({ src: posterUrl(e.posterPath, 'w92') as string, title: e.title, done: e.status !== 'planned' })),
        more: inMonth.length - picks.length,
        plans: planNames.slice(0, 3), morePlans: Math.max(0, planNames.length - 3),
        releases: releases.slice(0, 3),
        empty: inMonth.length === 0 && planNames.length === 0,
        isCurrent: year === now.getFullYear() && month === now.getMonth() + 1,
      };
    });
  });

  public readonly hasProvisional = computed(() => this.cards().some(c => c.releases.some(r => r.provisional)));

  public fmt(d: string) { return formatDate(d); }
}

function keyOf(e: PlanEntry, groups: Map<number, { sortOrder: number }>): number {
  const g = e.groupId != null ? groups.get(e.groupId) : undefined;
  return g ? g.sortOrder + e.sortOrder / 1e6 : e.sortOrder;
}
