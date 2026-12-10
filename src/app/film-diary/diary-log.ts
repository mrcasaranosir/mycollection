import { Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { DiaryStore } from './diary-store.service';
import { DIARY_FLAGS, DiaryFilm, MONTHS, average, formatDate } from './diary-model';
import { PosterComponent, StarsComponent } from './diary-ui';

interface MonthGroup { key: string; label: string; films: DiaryFilm[]; }

@Component({
  selector: 'fd-log',
  standalone: true,
  imports: [FormsModule, RouterLink, StarsComponent, PosterComponent],
  template: `
    <header class="fd-head">
      <div>
        <h1 class="fd-title">{{ year() ?? 'Film Diary' }}</h1>
        <p class="fd-eyebrow">{{ year() ? 'A year in films' : 'My watched films' }}</p>
      </div>
      <div class="fd-head__actions">
        <button class="fd-icon-btn" [class.is-on]="showFilters()" (click)="showFilters.set(!showFilters())" aria-label="Filter">
          <i class="pi pi-filter"></i>
          @if (activeFilterCount()) { <span class="fd-dot">{{ activeFilterCount() }}</span> }
        </button>
      </div>
    </header>

    <div class="fd-years" role="tablist" aria-label="Year">
      @for (y of store.years(); track y) {
        <button role="tab" [class.is-active]="y === year()" (click)="year.set(y); limit.set(12)">{{ y }}</button>
      }
      <button role="tab" [class.is-active]="year() === null" (click)="year.set(null); limit.set(12)">All</button>
    </div>

    <section class="fd-tiles">
      <div class="fd-tile"><i class="pi pi-video"></i><div><span class="fd-tile__num">{{ inYear().length }}</span><span class="fd-tile__label">Films</span></div></div>
      <div class="fd-tile"><i class="pi pi-star"></i><div><span class="fd-tile__num">{{ avgRating() ?? '–' }}</span><span class="fd-tile__label">Avg rating</span></div></div>
      <div class="fd-tile"><i class="pi pi-sync"></i><div><span class="fd-tile__num">{{ rewatchCount() }}</span><span class="fd-tile__label">Rewatches</span></div></div>
      <div class="fd-tile"><i class="pi pi-calendar"></i><div><span class="fd-tile__num fd-tile__num--sm">{{ topMonth() }}</span><span class="fd-tile__label">Most-watched month</span></div></div>
    </section>

    @if (showFilters()) {
      <section class="fd-panel fd-filters">
        <div class="fd-filters__row">
          <label class="fd-search">
            <i class="pi pi-search"></i>
            <input type="search" placeholder="Search title, director, tag or notes…" [ngModel]="query()" (ngModelChange)="query.set($event)" />
          </label>
          <button class="fd-link-btn" (click)="reset()">Reset</button>
        </div>
        <div class="fd-filters__row">
          <span class="fd-filters__label">Rating</span>
          <div class="fd-chips">
            <button class="fd-chip" [class.is-on]="minRating() === null" (click)="minRating.set(null)">Any</button>
            @for (r of [5, 4.5, 4, 3.5, 3, 2]; track r) {
              <button class="fd-chip" [class.is-on]="minRating() === r" (click)="minRating.set(r)">{{ r === 5 ? '5★' : r + '★+' }}</button>
            }
            <button class="fd-chip" [class.is-on]="minRating() === 0" (click)="minRating.set(0)">Unrated</button>
          </div>
        </div>
        <div class="fd-filters__row">
          <span class="fd-filters__label">Viewing</span>
          <div class="fd-chips">
            <button class="fd-chip" [class.is-on]="rewatch() === null" (click)="rewatch.set(null)">All</button>
            <button class="fd-chip" [class.is-on]="rewatch() === false" (click)="rewatch.set(false)">First watch</button>
            <button class="fd-chip" [class.is-on]="rewatch() === true" (click)="rewatch.set(true)"><i class="pi pi-sync"></i> Rewatch</button>
          </div>
        </div>
        <div class="fd-filters__row">
          <span class="fd-filters__label">Category</span>
          <div class="fd-chips">
            @for (f of flags; track f.key) {
              <button class="fd-chip" [class.is-on]="flag() === f.key" (click)="flag.set(flag() === f.key ? null : f.key)">{{ f.label }}</button>
            }
          </div>
        </div>
      </section>
    }

    @if (!store.loaded()) {
      <div class="fd-empty"><i class="pi pi-spin pi-spinner"></i><span>Loading your diary…</span></div>
    } @else if (groups().length === 0) {
      <div class="fd-empty">
        <i class="pi pi-video"></i>
        <span>{{ store.films().length ? 'No films match these filters.' : 'Your diary is empty. Log your first film!' }}</span>
      </div>
    } @else {
      @if (activeFilterCount()) { <p class="fd-count">{{ filtered().length }} of {{ inYear().length }} films</p> }
      @for (g of visibleGroups(); track g.key) {
        <section class="fd-month">
          <header class="fd-month__head">
            <h2>{{ g.label }}</h2>
            <span>{{ g.films.length }} {{ g.films.length === 1 ? 'film' : 'films' }}</span>
          </header>
          @for (f of g.films; track f.id) {
            <a class="fd-row" [routerLink]="['/diary/film', f.id]">
              <fd-poster class="fd-row__poster" [path]="f.posterPath" [title]="f.name" size="w92" />
              <div class="fd-row__main">
                <span class="fd-row__title">{{ f.name }} @if (f.year) {<span class="fd-row__year">({{ f.year }})</span>}</span>
                <span class="fd-row__sub">{{ f.director }}</span>
              </div>
              <fd-stars class="fd-row__stars" [rating]="f.rating" />
              <i class="pi pi-sync fd-row__rewatch" [class.is-on]="f.rewatch" [attr.aria-label]="f.rewatch ? 'Rewatch' : null"></i>
              <span class="fd-row__date"><i class="pi pi-calendar"></i>{{ fmt(f.watchedDate) }}</span>
              <i class="pi pi-angle-right fd-row__chev"></i>
            </a>
          }
        </section>
      }
      @if (visibleGroups().length < groups().length) {
        <button class="fd-btn fd-btn--ghost fd-more" (click)="limit.set(limit() + 12)">Show earlier months</button>
      }
    }
  `,
})
export class DiaryLogComponent {
  public readonly store = inject(DiaryStore);
  public readonly flags = DIARY_FLAGS;

  public readonly year = signal<number | null>(new Date().getFullYear());
  public readonly showFilters = signal(false);
  public readonly query = signal('');
  public readonly minRating = signal<number | null>(null);
  public readonly rewatch = signal<boolean | null>(null);
  public readonly flag = signal<string | null>(null);
  public readonly limit = signal(12);

  constructor() {
    // Start on the most recent year that has entries.
    void this.store.ensureLoaded().then(() => {
      const years = this.store.years();
      if (years.length && !years.includes(this.year() ?? -1)) this.year.set(years[0]);
    });
  }

  public readonly inYear = computed(() => {
    const y = this.year();
    const films = this.store.films();
    return y === null ? films : films.filter(f => f.watchedDate.startsWith(String(y)));
  });

  public readonly filtered = computed(() => {
    const q = this.query().trim().toLowerCase();
    const min = this.minRating();
    const rw = this.rewatch();
    const fl = this.flag();
    return this.inYear().filter(f =>
      (!q || f.name.toLowerCase().includes(q) || (f.director ?? '').toLowerCase().includes(q)
        || (f.notes ?? '').toLowerCase().includes(q) || f.tags.some(t => t.toLowerCase().includes(q)))
      && (min === null || (min === 0 ? f.rating === null : (f.rating ?? 0) >= min))
      && (rw === null || f.rewatch === rw)
      && (!fl || f.flags.includes(fl))
    );
  });

  public readonly groups = computed<MonthGroup[]>(() => {
    const map = new Map<string, DiaryFilm[]>();
    for (const f of this.filtered()) {
      const key = f.watchedDate.slice(0, 7);
      (map.get(key) ?? map.set(key, []).get(key)!).push(f);
    }
    const showYear = this.year() === null;
    return [...map.entries()].map(([key, films]) => ({
      key,
      label: MONTHS[Number(key.slice(5, 7)) - 1] + (showYear ? ' ' + key.slice(0, 4) : ''),
      films,
    }));
  });

  public readonly visibleGroups = computed(() => this.groups().slice(0, this.limit()));

  public readonly avgRating = computed(() => {
    const avg = average(this.inYear().filter(f => f.rating !== null).map(f => f.rating!));
    return avg === null ? null : avg.toFixed(2);
  });

  public readonly rewatchCount = computed(() => this.inYear().filter(f => f.rewatch).length);

  public readonly topMonth = computed(() => {
    const counts = new Map<string, number>();
    for (const f of this.inYear()) {
      const key = this.year() === null ? f.watchedDate.slice(0, 7) : f.watchedDate.slice(5, 7);
      counts.set(key, (counts.get(key) ?? 0) + 1);
    }
    let best = ''; let n = 0;
    for (const [k, v] of counts) if (v > n) { best = k; n = v; }
    if (!best) return '–';
    const name = this.year() === null
      ? MONTHS[Number(best.slice(5, 7)) - 1].slice(0, 3) + ' ' + best.slice(0, 4)
      : MONTHS[Number(best) - 1];
    return `${name} (${n})`;
  });

  public readonly activeFilterCount = computed(() =>
    [this.query().trim(), this.minRating() !== null, this.rewatch() !== null, this.flag()].filter(Boolean).length);

  public reset() {
    this.query.set(''); this.minRating.set(null); this.rewatch.set(null); this.flag.set(null);
  }

  public fmt(iso: string) { return formatDate(iso); }
}
