import { Component, computed, inject, signal } from '@angular/core';
import { CdkDrag, CdkDragDrop, CdkDragPlaceholder, CdkDropList } from '@angular/cdk/drag-drop';
import {
  MONTHS, PlanEntry, PlanGroup, ReleaseInfo, ReleaseKind, diffDays, formatDate, isoDate, daysInMonth,
  planTypeIcon, planTypeLabel, posterUrl, progressOf, releaseKindLabel, releaseStatusLabel, sortBetween, todayIso,
} from './plan-model';
import { PlanStore } from './plan-store.service';
import { PlanUi } from './plan-ui.service';
import { PlanEntryRowComponent, PlanMenu, PlanProgressComponent } from './plan-shared';
import { groupMenuItems } from './plan-list';

@Component({
  selector: 'pl-plans',
  standalone: true,
  imports: [CdkDropList, CdkDrag, CdkDragPlaceholder, PlanEntryRowComponent, PlanProgressComponent],
  template: `
    <div class="pl-seg pl-seg--tabs" role="tablist">
      <button type="button" role="tab" [class.is-on]="tab() === 'plans'" (click)="tab.set('plans')"><i class="pi pi-folder"></i>Plans <span class="pl-count">{{ cards().length }}</span></button>
      <button type="button" role="tab" [class.is-on]="tab() === 'upcoming'" (click)="openUpcoming()"><i class="pi pi-ticket"></i>Upcoming releases</button>
    </div>

    @if (tab() === 'plans') {
      @if (cards().length === 0) {
        <div class="pl-empty-note">
          <i class="pi pi-folder-open"></i>
          <p>No plans in {{ store.year() }} yet.</p>
          <p class="pl-muted">Plans group films into a franchise rewatch, a director marathon, an event like Horrorfest, or the build-up to a new release.</p>
          <button type="button" class="pl-btn pl-btn--primary" (click)="ui.groupEdit.set({ id: null })"><i class="pi pi-plus"></i>Create a plan</button>
        </div>
      }
      <div class="pl-plans">
        @for (c of cards(); track c.group.id) {
          <article class="pl-plan" [class.is-open]="open().has(c.group.id)" [class.has-warning]="!!c.change">
            <div class="pl-plan__top">
              <div class="pl-plan__art">
                @if (c.art; as src) { <img [src]="src" alt="" loading="lazy" /> } @else { <i class="pi {{ icon(c.group.planType) }}"></i> }
              </div>
              <div class="pl-plan__info">
                <h3 class="pl-plan__name">{{ c.group.name }}</h3>
                <div class="pl-plan__meta">
                  @if (label(c.group.planType); as t) { <span class="pl-chip"><i class="pi {{ icon(c.group.planType) }}"></i>{{ t }}</span> }
                  <span class="pl-meta"><i class="pi pi-calendar"></i>{{ c.when }}</span>
                  <span class="pl-meta">{{ c.films.length }} {{ c.films.length === 1 ? 'film' : 'films' }}</span>
                </div>
                @if (c.group.description) { <p class="pl-plan__desc">{{ c.group.description }}</p> }
                <pl-progress [p]="c.progress" />
              </div>
              <button type="button" class="pl-icon-btn" (click)="groupMenu($event, c.group)" aria-label="Plan options"><i class="pi pi-ellipsis-h"></i></button>
            </div>

            @if (c.group.releaseTitle) {
              <div class="pl-milestone" [class.is-unknown]="!c.group.releaseDate">
                <i class="pi" [class.pi-ticket]="c.group.releaseKind !== 'physical'" [class.pi-box]="c.group.releaseKind === 'physical'"></i>
                <div class="pl-milestone__text">
                  <span class="pl-milestone__title">{{ c.group.releaseTitle }}</span>
                  @if (c.group.releaseDate) {
                    <span>{{ kindLabel(c.group.releaseKind) }} {{ fmt(c.group.releaseDate, true) }}</span>
                    <span class="pl-badge" [class.pl-badge--ok]="c.group.releaseStatus === 'confirmed'">{{ statusLabel(c.group.releaseStatus) }}</span>
                    @if (c.countdown) { <span class="pl-muted">{{ c.countdown }}</span> }
                  } @else {
                    <span class="pl-muted">Release date unknown — this plan stays provisional until one is announced.</span>
                  }
                  @if (c.group.releaseManual) { <span class="pl-muted">(entered by you)</span> }
                </div>
              </div>
            }

            @if (c.change; as ch) {
              <div class="pl-warning" role="alert">
                <i class="pi pi-exclamation-triangle"></i>
                <div>
                  <strong>The release date has changed.</strong>
                  {{ c.group.releaseDate ? fmt(c.group.releaseDate, true) : 'Unknown' }} → {{ ch.date ? fmt(ch.date, true) : 'unknown' }}
                  ({{ statusLabel(ch.status).toLowerCase() }}). Your schedule hasn’t been changed.
                  <div class="pl-warning__actions">
                    <button type="button" class="pl-btn pl-btn--small pl-btn--primary" (click)="ui.scheduleOpen.set({ groupId: c.group.id })">Reschedule…</button>
                    <button type="button" class="pl-btn pl-btn--small" (click)="store.acceptReleaseDate(c.group.id)">Update date, keep schedule</button>
                    <button type="button" class="pl-btn pl-btn--small pl-btn--ghost" (click)="store.clearReleaseChange(c.group.id)">Dismiss</button>
                  </div>
                </div>
              </div>
            }

            <div class="pl-plan__actions">
              <button type="button" class="pl-btn pl-btn--small" (click)="toggle(c.group.id)">
                <i class="pi" [class.pi-chevron-down]="!open().has(c.group.id)" [class.pi-chevron-up]="open().has(c.group.id)"></i>
                {{ open().has(c.group.id) ? 'Hide films' : 'Viewing order' }}
              </button>
              <button type="button" class="pl-btn pl-btn--small" (click)="ui.openAdd({ month: c.group.homeMonth, groupId: c.group.id })"><i class="pi pi-plus"></i>Add films</button>
              <button type="button" class="pl-btn pl-btn--small" (click)="ui.scheduleOpen.set({ groupId: c.group.id })" [disabled]="!c.films.length"><i class="pi pi-calendar-plus"></i>Auto-schedule</button>
            </div>

            @if (open().has(c.group.id)) {
              <ol class="pl-plan__films" cdkDropList [cdkDropListData]="c.films" [cdkDropListDisabled]="ui.selecting() || ui.touch" (cdkDropListDropped)="reorder($event, c.group)">
                @for (e of c.films; track e.id; let i = $index) {
                  <li class="pl-drag-row pl-plan__film" cdkDrag [cdkDragData]="e" [cdkDragDisabled]="ui.selecting() || ui.touch">
                    <div class="pl-drag-placeholder" *cdkDragPlaceholder></div>
                    <span class="pl-plan__n">{{ i + 1 }}</span>
                    <pl-entry-row [entry]="e" [draggable]="!ui.selecting() && !ui.touch" [showPoster]="true" />
                    @if (e.month !== c.group.homeMonth) { <span class="pl-chip pl-chip--muted pl-plan__month">{{ monthShort(e.month) }}</span> }
                  </li>
                } @empty {
                  <li class="pl-muted pl-plan__empty">No films yet. <button type="button" class="pl-link-btn" (click)="ui.openAdd({ month: c.group.homeMonth, groupId: c.group.id })">Add films</button></li>
                }
              </ol>
            }
          </article>
        }
      </div>
    } @else {
      <div class="pl-upcoming">
        <div class="pl-upcoming__filters">
          <select class="pl-select" [value]="upMonth()" (change)="upMonth.set(+$any($event.target).value); loadUpcoming()" aria-label="Month">
            @for (m of months; track $index) { <option [value]="$index + 1" [selected]="$index + 1 === upMonth()">{{ m }}</option> }
          </select>
          <select class="pl-select" [value]="upYear()" (change)="upYear.set(+$any($event.target).value); loadUpcoming()" aria-label="Year">
            @for (y of upYears; track y) { <option [value]="y" [selected]="y === upYear()">{{ y }}</option> }
          </select>
          <div class="pl-seg" role="group" aria-label="Release type">
            <button type="button" [class.is-on]="upKind() === 'theatrical'" (click)="upKind.set('theatrical'); loadUpcoming()"><i class="pi pi-ticket"></i>In cinemas</button>
            <button type="button" [class.is-on]="upKind() === 'physical'" (click)="upKind.set('physical'); loadUpcoming()"><i class="pi pi-box"></i>On Blu-ray / DVD</button>
          </div>
        </div>
        <p class="pl-hint pl-hint--text">UK release dates from TMDb. <strong>Confirmed</strong> = TMDb lists a UK date for a finished film; <strong>provisional</strong> = the date may still move or isn’t UK-specific. Cinema and disc dates are always listed separately.</p>

        @if (upLoading() && !upResults().length) { <div class="pl-loading"><i class="pi pi-spin pi-spinner"></i>Loading releases…</div> }
        @if (upError()) {
          <div class="pl-error-note">
            <p>{{ upError() }}</p>
            <p class="pl-muted">You can still add a release by hand: use <strong>Add film</strong> and set its release date in the planning details.</p>
          </div>
        }
        @if (!upLoading() && !upError() && !upResults().length) { <p class="pl-muted">TMDb has no UK {{ upKind() === 'physical' ? 'disc' : 'cinema' }} releases listed for {{ months[upMonth() - 1] }} {{ upYear() }} yet.</p> }

        <div class="pl-upgrid">
          @for (r of upResults(); track r.tmdbId) {
            <div class="pl-upcard">
              <div class="pl-upcard__poster">@if (poster(r.posterPath); as src) { <img [src]="src" alt="" loading="lazy" /> } @else { <i class="pi pi-video"></i> }</div>
              <div class="pl-upcard__body">
                <span class="pl-upcard__title">{{ r.title }}</span>
                @if (r[upKind()].date; as d) {
                  <span class="pl-meta">{{ kindLabel(upKind()) }} {{ fmt(d, true) }}</span>
                  <span class="pl-badge" [class.pl-badge--ok]="r[upKind()].status === 'confirmed'">{{ statusLabel(r[upKind()].status) }}@if (r[upKind()].source === 'primary') { · not UK }</span>
                } @else {
                  <span class="pl-meta pl-meta--muted">UK {{ upKind() === 'physical' ? 'disc' : 'cinema' }} date unknown</span>
                }
                @if (upKind() === 'physical' && r.theatrical.date) { <span class="pl-meta pl-meta--muted">Cinemas {{ fmt(r.theatrical.date, true) }}</span> }
                @if (inPlanner(r.tmdbId)) { <span class="pl-meta pl-meta--done"><i class="pi pi-check"></i>In your planner</span> }
                <div class="pl-upcard__actions">
                  <button type="button" class="pl-btn pl-btn--small pl-btn--primary" (click)="addRelease(r)"><i class="pi pi-plus"></i>Add</button>
                  @if (groupsForLink().length) {
                    <select class="pl-select pl-select--small" (change)="link(r, $any($event.target).value); $any($event.target).value = ''" aria-label="Link to a plan">
                      <option value="">Link to plan…</option>
                      @for (g of groupsForLink(); track g.id) { <option [value]="g.id">{{ g.name }}</option> }
                    </select>
                  }
                </div>
              </div>
            </div>
          }
        </div>
        @if (upPage() < upPages()) {
          <button type="button" class="pl-btn pl-upcoming__more" (click)="loadUpcoming(true)" [disabled]="upLoading()">
            @if (upLoading()) { <i class="pi pi-spin pi-spinner"></i> } Load more
          </button>
        }
      </div>
    }
  `,
})
export class PlanPlansComponent {
  public readonly store = inject(PlanStore);
  public readonly ui = inject(PlanUi);
  private readonly menu = inject(PlanMenu);
  public readonly months = MONTHS;

  public readonly tab = signal<'plans' | 'upcoming'>('plans');
  public readonly open = signal<Set<number>>(new Set());

  public readonly upMonth = signal(new Date().getMonth() + 1);
  public readonly upYear = signal(new Date().getFullYear());
  public readonly upKind = signal<ReleaseKind>('theatrical');
  public readonly upResults = signal<ReleaseInfo[]>([]);
  public readonly upLoading = signal(false);
  public readonly upError = signal('');
  public readonly upPage = signal(1);
  public readonly upPages = signal(0);
  public readonly upYears = Array.from({ length: 5 }, (_, i) => new Date().getFullYear() + i);
  private upSeq = 0;

  public readonly cards = computed(() => {
    const entries = this.store.entries();
    const changes = this.store.releaseChanges();
    const today = todayIso();
    return [...this.store.groups()]
      .sort((a, b) => (a.homeMonth ?? 13) - (b.homeMonth ?? 13) || a.sortOrder - b.sortOrder)
      .filter(g => !this.ui.search().trim() || g.name.toLowerCase().includes(this.ui.search().trim().toLowerCase())
        || entries.some(e => e.groupId === g.id && this.ui.matches(e, g)))
      .map(g => {
        const films = entries.filter(e => e.groupId === g.id).sort((a, b) => a.sortOrder - b.sortOrder);
        const months = [...new Set(films.map(f => f.month).filter((m): m is number => m != null))].sort((a, b) => a - b);
        if (g.homeMonth && !months.includes(g.homeMonth)) months.unshift(g.homeMonth);
        let when = months.length === 0 ? 'No month yet' : months.length === 1 ? MONTHS[months[0] - 1]
          : `${MONTHS[months[0] - 1]} – ${MONTHS[months[months.length - 1] - 1]}`;
        if (g.startDate && g.endDate) when = `${formatDate(g.startDate)} – ${formatDate(g.endDate)}`;
        let countdown = '';
        if (g.releaseDate) {
          const d = diffDays(today, g.releaseDate);
          countdown = d > 1 ? `in ${d} days` : d === 1 ? 'tomorrow' : d === 0 ? 'today' : 'released';
        }
        const art = posterUrl(g.artworkPath ?? films.find(f => f.posterPath)?.posterPath, 'w154');
        return { group: g, films, progress: progressOf(films), when, countdown, art, change: changes.get(g.id) ?? null };
      });
  });

  public readonly groupsForLink = computed(() => this.store.groups());

  public icon(t: string | null) { return planTypeIcon(t); }
  public label(t: string | null) { return planTypeLabel(t); }
  public kindLabel(k: ReleaseKind | null) { return releaseKindLabel(k); }
  public statusLabel(s: PlanGroup['releaseStatus']) { return releaseStatusLabel(s); }
  public fmt(d: string, year = false) { return formatDate(d, { year }); }
  public poster(p: string | null) { return posterUrl(p, 'w154'); }
  public monthShort(m: number | null) { return m ? MONTHS[m - 1].slice(0, 3) : 'No month'; }
  public inPlanner(tmdbId: number) { return this.store.entries().some(e => e.tmdbId === tmdbId); }

  public toggle(id: number) {
    this.open.update(s => { const n = new Set(s); n.has(id) ? n.delete(id) : n.add(id); return n; });
  }

  public groupMenu(event: Event, g: PlanGroup) {
    this.menu.open(event, groupMenuItems(g, g.homeMonth, this.store, this.ui));
  }

  public reorder(event: CdkDragDrop<PlanEntry[]>, g: PlanGroup) {
    if (event.previousIndex === event.currentIndex) return;
    const films = event.container.data.slice();
    const [moved] = films.splice(event.previousIndex, 1);
    films.splice(event.currentIndex, 0, moved);
    const i = event.currentIndex;
    const sortOrder = sortBetween(films[i - 1]?.sortOrder ?? null, films[i + 1]?.sortOrder ?? null);
    void this.store.updateEntry(moved.id, { sortOrder }, `Moved ${moved.title} in “${g.name}”`);
  }

  // ── Upcoming releases ──────────────────────────────────────
  public openUpcoming() {
    this.tab.set('upcoming');
    if (!this.upResults().length && !this.upLoading()) {
      if (this.store.year() > new Date().getFullYear()) { this.upYear.set(this.store.year()); this.upMonth.set(1); }
      void this.loadUpcoming();
    }
  }

  public async loadUpcoming(more = false) {
    const seq = ++this.upSeq;
    const page = more ? this.upPage() + 1 : 1;
    if (!more) this.upResults.set([]);
    this.upLoading.set(true);
    this.upError.set('');
    const y = this.upYear(), m = this.upMonth();
    const res = await this.store.fetchUpcoming(isoDate(y, m, 1), isoDate(y, m, daysInMonth(y, m)), this.upKind(), page);
    if (seq !== this.upSeq) return;
    this.upLoading.set(false);
    if (!res) { this.upError.set('Upcoming releases could not be loaded from TMDb right now.'); return; }
    const kind = this.upKind();
    const prev = more ? this.upResults() : [];
    const list = [...prev, ...res.releases.filter(r => !prev.some(x => x.tmdbId === r.tmdbId))];
    list.sort((a, b) => (a[kind].date ?? '9999').localeCompare(b[kind].date ?? '9999'));
    this.upResults.set(list);
    this.upPage.set(page);
    this.upPages.set(res.totalPages);
  }

  public addRelease(r: ReleaseInfo) {
    const d = r[this.upKind()].date;
    const year = this.store.year();
    const month = d && Number(d.slice(0, 4)) === year ? Number(d.slice(5, 7)) : null;
    this.ui.openAdd({ release: { ...r }, releaseKind: this.upKind(), month });
  }

  public link(r: ReleaseInfo, groupIdRaw: string) {
    const groupId = Number(groupIdRaw);
    if (!groupId) return;
    const kind = this.upKind();
    const g = this.store.groups().find(x => x.id === groupId);
    void this.store.updateGroup(groupId, {
      releaseTmdbId: r.tmdbId, releaseTitle: r.title, releaseKind: kind, releaseDate: r[kind].date,
      releaseStatus: r[kind].status, releaseManual: false, artworkPath: g?.artworkPath ?? r.posterPath,
    }, `Linked ${r.title} to “${g?.name ?? 'plan'}”`);
  }
}
