import { Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { DiaryStore } from './diary-store.service';
import { DIARY_FLAGS, DiaryFilm, formatDate } from './diary-model';
import { PosterComponent, StarsComponent } from './diary-ui';

type SortKey = 'watched' | 'rating' | 'title' | 'release';

@Component({
  selector: 'fd-browse',
  standalone: true,
  imports: [FormsModule, RouterLink, StarsComponent, PosterComponent],
  template: `
    <header class="fd-head">
      <div>
        <h1 class="fd-title">Browse Films</h1>
        <p class="fd-eyebrow">Filter your film diary</p>
      </div>
    </header>

    <label class="fd-search fd-search--big">
      <i class="pi pi-search"></i>
      <input type="search" placeholder="Search your films, directors, tags…" [ngModel]="query()" (ngModelChange)="query.set($event); limit.set(60)" />
    </label>

    <button type="button" class="fd-filter-toggle" [class.is-open]="filtersOpen()" (click)="filtersOpen.set(!filtersOpen())"
            [attr.aria-expanded]="filtersOpen()" aria-controls="fd-browse-filters">
      <i class="pi pi-sliders-h" aria-hidden="true"></i>
      <span>Filters @if (activeFilters()) { <b>{{ activeFilters() }} on</b> }</span>
      <span class="fd-filter-toggle__count">{{ results().length }} {{ results().length === 1 ? 'film' : 'films' }}</span>
      <i class="pi" [class.pi-chevron-down]="!filtersOpen()" [class.pi-chevron-up]="filtersOpen()" aria-hidden="true"></i>
    </button>

    <section id="fd-browse-filters" class="fd-panel fd-browse-filters" [class.is-open]="filtersOpen()">
      <div class="fd-browse-filters__col">
        <span class="fd-filters__label">Categories</span>
        <div class="fd-chips">
          @for (f of flagList; track f.key) {
            <button class="fd-chip" [class.is-on]="selectedFlags().includes(f.key)" [attr.aria-pressed]="selectedFlags().includes(f.key)" (click)="toggleFlag(f.key)">
              <i class="pi {{ f.icon }}"></i> {{ f.label }}
            </button>
          }
        </div>
      </div>
      <div class="fd-browse-filters__col fd-browse-filters__col--narrow">
        <span class="fd-filters__label">Rating <strong>{{ minRating() ? '≥ ' + minRating()!.toFixed(1) : 'Any' }}</strong></span>
        <input class="fd-range" type="range" min="0" max="5" step="0.5" [ngModel]="minRating()" (ngModelChange)="minRating.set(+$event); limit.set(60)" aria-label="Minimum rating" />
        <div class="fd-range__ticks"><span>Any</span><span>1</span><span>2</span><span>3</span><span>4</span><span>5</span></div>

        <span class="fd-filters__label">Release year</span>
        <div class="fd-year-range">
          <select [ngModel]="fromYear()" (ngModelChange)="fromYear.set($event === null ? null : +$event)" aria-label="From year">
            <option [ngValue]="null">From</option>
            @for (y of releaseYears(); track y) { <option [ngValue]="y">{{ y }}</option> }
          </select>
          <span>–</span>
          <select [ngModel]="toYear()" (ngModelChange)="toYear.set($event === null ? null : +$event)" aria-label="To year">
            <option [ngValue]="null">To</option>
            @for (y of releaseYears(); track y) { <option [ngValue]="y">{{ y }}</option> }
          </select>
        </div>

        <span class="fd-filters__label">Viewing</span>
        <div class="fd-chips">
          <button class="fd-chip" [class.is-on]="rewatch() === null" (click)="rewatch.set(null)">All</button>
          <button class="fd-chip" [class.is-on]="rewatch() === false" (click)="rewatch.set(false)">First watch</button>
          <button class="fd-chip" [class.is-on]="rewatch() === true" (click)="rewatch.set(true)">Rewatch</button>
        </div>
      </div>
    </section>

    <div class="fd-results-bar">
      <h2 class="fd-h2">{{ results().length }} {{ results().length === 1 ? 'film matches' : 'films match' }}</h2>
      <div class="fd-results-bar__right">
        <label class="fd-select">
          <span>Sort by</span>
          <select [ngModel]="sort()" (ngModelChange)="sort.set($event)">
            <option value="watched">Date watched</option>
            <option value="rating">Rating</option>
            <option value="title">Title</option>
            <option value="release">Release year</option>
          </select>
        </label>
        <div class="fd-toggle">
          <button [class.is-on]="view() === 'grid'" (click)="view.set('grid')" aria-label="Grid view"><i class="pi pi-th-large"></i></button>
          <button [class.is-on]="view() === 'list'" (click)="view.set('list')" aria-label="List view"><i class="pi pi-list"></i></button>
        </div>
        @if (isFiltered()) { <button type="button" class="fd-btn fd-btn--ghost fd-btn--small" (click)="reset()"><i class="pi pi-filter-slash" aria-hidden="true"></i>Clear filters</button> }
      </div>
    </div>

    @if (view() === 'grid') {
      <div class="fd-grid">
        @for (f of shown(); track f.id) {
          <a class="fd-card" [routerLink]="['/diary/film', f.id]" [title]="f.name">
            <fd-poster [path]="f.posterPath" [title]="f.name" size="w342" [showTitle]="true" />
            <div class="fd-card__meta">
              <span class="fd-card__title">{{ f.name }}</span>
              <span class="fd-card__sub">{{ f.year }} @if (f.rating) {· <i class="pi pi-star-fill"></i> {{ f.rating }}}</span>
            </div>
          </a>
        }
      </div>
    } @else {
      <div class="fd-panel fd-list">
        @for (f of shown(); track f.id) {
          <a class="fd-row" [routerLink]="['/diary/film', f.id]">
            <fd-poster class="fd-row__poster" [path]="f.posterPath" [title]="f.name" size="w92" />
            <div class="fd-row__main">
              <span class="fd-row__title">{{ f.name }} @if (f.year) {<span class="fd-row__year">({{ f.year }})</span>}</span>
              <span class="fd-row__sub">{{ f.director }}</span>
            </div>
            <fd-stars class="fd-row__stars" [rating]="f.rating" />
            <i class="pi pi-sync fd-row__rewatch" [class.is-on]="f.rewatch"></i>
            <span class="fd-row__date"><i class="pi pi-calendar"></i>{{ fmt(f.watchedDate) }}</span>
          </a>
        }
      </div>
    }

    @if (shown().length < results().length) {
      <button class="fd-btn fd-btn--ghost fd-more" (click)="limit.set(limit() + 60)">Show more ({{ results().length - shown().length }} left)</button>
    }
  `,
})
export class DiaryBrowseComponent {
  public readonly store = inject(DiaryStore);
  public readonly flagList = DIARY_FLAGS;

  public readonly query = signal('');
  public readonly selectedFlags = signal<string[]>([]);
  public readonly minRating = signal(0);
  public readonly fromYear = signal<number | null>(null);
  public readonly toYear = signal<number | null>(null);
  public readonly rewatch = signal<boolean | null>(null);
  public readonly filtersOpen = signal(false);
  /** How many filters (not the search) are switched on — shown on the phone filter button. */
  public readonly activeFilters = computed(() =>
    this.selectedFlags().length + (this.minRating() ? 1 : 0) + (this.fromYear() !== null || this.toYear() !== null ? 1 : 0) + (this.rewatch() !== null ? 1 : 0));
  public readonly sort = signal<SortKey>('watched');
  public readonly view = signal<'grid' | 'list'>('grid');
  public readonly limit = signal(60);

  public readonly releaseYears = computed(() => {
    const set = new Set(this.store.films().map(f => f.year).filter((y): y is number => !!y));
    return [...set].sort((a, b) => a - b);
  });

  public readonly results = computed<DiaryFilm[]>(() => {
    const q = this.query().trim().toLowerCase();
    const flags = this.selectedFlags();
    const min = this.minRating();
    const from = this.fromYear(); const to = this.toYear();
    const rw = this.rewatch();
    const list = this.store.films().filter(f =>
      (!q || f.name.toLowerCase().includes(q) || (f.director ?? '').toLowerCase().includes(q)
        || f.tags.some(t => t.toLowerCase().includes(q)) || (f.notes ?? '').toLowerCase().includes(q))
      && flags.every(k => f.flags.includes(k))
      && (!min || (f.rating ?? 0) >= min)
      && (from === null || (f.year ?? 0) >= from)
      && (to === null || (f.year ?? 9999) <= to)
      && (rw === null || f.rewatch === rw)
    );
    const s = this.sort();
    if (s === 'rating') return [...list].sort((a, b) => (b.rating ?? -1) - (a.rating ?? -1) || b.watchedDate.localeCompare(a.watchedDate));
    if (s === 'title') return [...list].sort((a, b) => a.name.localeCompare(b.name));
    if (s === 'release') return [...list].sort((a, b) => (b.year ?? 0) - (a.year ?? 0) || a.name.localeCompare(b.name));
    return list;
  });

  public readonly shown = computed(() => this.results().slice(0, this.limit()));

  public readonly isFiltered = computed(() =>
    !!this.query().trim() || this.selectedFlags().length > 0 || !!this.minRating()
    || this.fromYear() !== null || this.toYear() !== null || this.rewatch() !== null);

  public toggleFlag(key: string) {
    this.selectedFlags.update(list => list.includes(key) ? list.filter(k => k !== key) : [...list, key]);
    this.limit.set(60);
  }

  public reset() {
    this.query.set(''); this.selectedFlags.set([]); this.minRating.set(0);
    this.fromYear.set(null); this.toYear.set(null); this.rewatch.set(null); this.limit.set(60);
  }

  public fmt(iso: string) { return formatDate(iso); }
}
