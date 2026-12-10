import { Component, computed, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { DiaryStore } from './diary-store.service';
import { DIARY_FLAGS, DiaryFilm, MONTHS_SHORT, average, flagSlug } from './diary-model';

interface Count { label: string; count: number; pct: number; }

/** Tags that say where or who with, rather than what the film is. */
const WATCHED_WITH = ['with soph', 'on my own'];

@Component({
  selector: 'fd-stats',
  standalone: true,
  imports: [RouterLink],
  template: `
    <header class="fd-review-head">
      <p class="fd-eyebrow">My film diary</p>
      <h1 class="fd-review-title">{{ year() === null ? 'All Time' : 'Year in Review' }}</h1>
      <p class="fd-eyebrow">{{ year() === null ? 'Every film since ' + firstYear() : year() + ' · a year of watching' }}</p>
    </header>

    <div class="fd-years fd-years--center" role="tablist" aria-label="Year">
      @for (y of store.years(); track y) {
        <button role="tab" [class.is-active]="y === year()" (click)="year.set(y)">{{ y }}</button>
      }
      <button role="tab" [class.is-active]="year() === null" (click)="year.set(null)">All time</button>
    </div>

    @if (!store.loaded()) {
      <div class="fd-empty"><i class="pi pi-spin pi-spinner"></i><span>Loading…</span></div>
    } @else if (films().length === 0) {
      <div class="fd-empty"><i class="pi pi-chart-bar"></i><span>No films logged {{ year() ? 'in ' + year() : 'yet' }}.</span></div>
    } @else {
      <section class="fd-big-tiles">
        <div class="fd-big-tile"><i class="pi pi-video"></i><div><span class="fd-big-tile__label">Total films</span><span class="fd-big-tile__num">{{ films().length }}</span></div></div>
        @if (hours()) {
          <div class="fd-big-tile"><i class="pi pi-clock"></i><div><span class="fd-big-tile__label">Hours watched</span><span class="fd-big-tile__num">{{ hours() }}</span></div></div>
        }
        <div class="fd-big-tile"><i class="pi pi-star"></i><div><span class="fd-big-tile__label">Average rating</span><span class="fd-big-tile__num">{{ avg() ?? '–' }}</span></div></div>
        <div class="fd-big-tile"><i class="pi pi-sync"></i><div><span class="fd-big-tile__label">Rewatches</span><span class="fd-big-tile__num">{{ rewatches() }}</span></div></div>
      </section>

      <div class="fd-stats-grid">
        <section class="fd-panel fd-stat fd-stat--wide">
          <h2 class="fd-h3">{{ year() === null ? 'Films watched by year' : 'Films watched by month' }}</h2>
          <div class="fd-bars">
            @for (b of timeline(); track b.label) {
              <div class="fd-bars__col">
                <span class="fd-bars__val">{{ b.count }}</span>
                <div class="fd-bars__bar" [style.height.%]="b.pct"></div>
                <span class="fd-bars__label">{{ b.label }}</span>
              </div>
            }
          </div>
        </section>

        <section class="fd-panel fd-stat">
          <h2 class="fd-h3">Rating distribution</h2>
          @if (ratedCount()) {
            @for (r of ratings(); track r.label) {
              <div class="fd-hbar fd-hbar--rating"><span>{{ r.label }}</span><div><i [style.width.%]="r.pct"></i></div><strong>{{ r.count }}</strong></div>
            }
            <p class="fd-sub fd-stat__note">{{ ratedCount() }} of {{ films().length }} films rated</p>
          } @else {
            <p class="fd-sub">No ratings logged {{ year() ? 'in ' + year() : '' }}.</p>
          }
        </section>

        <section class="fd-panel fd-stat">
          <h2 class="fd-h3">Top directors</h2>
          @for (d of directors(); track d.label; let i = $index) {
            <div class="fd-rankrow"><span class="fd-rankrow__n">{{ i + 1 }}</span><span>{{ d.label }}</span><strong>{{ d.count }} films</strong></div>
          }
        </section>

        <section class="fd-panel fd-stat fd-stat--wide">
          <h2 class="fd-h3">Key categories</h2>
          <div class="fd-cat-tiles">
            @for (c of categories(); track c.key) {
              <a class="fd-cat" [style.--tone]="c.tone" [routerLink]="['/diary/collections', c.slug]">
                <i class="pi {{ c.icon }}"></i>
                <span class="fd-cat__num">{{ c.count }}</span>
                <span class="fd-cat__label">{{ c.label }}</span>
              </a>
            }
          </div>
        </section>

        <section class="fd-panel fd-stat">
          <h2 class="fd-h3">Top tags</h2>
          <div class="fd-tagcloud">
            @for (t of tags(); track t.label) {
              <span class="fd-tag">{{ t.label }} <strong>{{ t.count }}</strong></span>
            }
          </div>
        </section>

        <section class="fd-panel fd-stat">
          <h2 class="fd-h3">Watched with</h2>
          @for (w of company(); track w.label) {
            <div class="fd-hbar"><span>{{ w.label }}</span><div><i [style.width.%]="w.pct"></i></div><strong>{{ w.count }}</strong></div>
          }
          @if (languages().length) {
            <h2 class="fd-h3 fd-h3--gap">Foreign languages</h2>
            @for (l of languages(); track l.label) {
              <div class="fd-hbar"><span>{{ l.label }}</span><div><i [style.width.%]="l.pct"></i></div><strong>{{ l.count }}</strong></div>
            }
          }
        </section>

        <section class="fd-panel fd-stat">
          <h2 class="fd-h3">Release decades</h2>
          @for (d of decades(); track d.label) {
            <div class="fd-hbar"><span>{{ d.label }}</span><div><i [style.width.%]="d.pct"></i></div><strong>{{ d.count }}</strong></div>
          }
        </section>
      </div>
    }
  `,
})
export class DiaryStatsComponent {
  public readonly store = inject(DiaryStore);
  public readonly year = signal<number | null>(null);

  constructor() {
    void this.store.ensureLoaded().then(() => this.year.set(this.store.years()[0] ?? null));
  }

  public readonly films = computed<DiaryFilm[]>(() => {
    const y = this.year();
    const all = this.store.films();
    return y === null ? all : all.filter(f => f.watchedDate.startsWith(String(y)));
  });

  public readonly firstYear = computed(() => this.store.years().at(-1) ?? '');

  public readonly hours = computed(() => {
    const mins = this.films().reduce((s, f) => s + (f.runtime ?? 0), 0);
    return mins ? Math.round(mins / 60).toLocaleString('en-GB') : null;
  });

  public readonly ratedCount = computed(() => this.films().filter(f => f.rating !== null).length);
  public readonly avg = computed(() => {
    const a = average(this.films().filter(f => f.rating !== null).map(f => f.rating!));
    return a === null ? null : a.toFixed(2);
  });
  public readonly rewatches = computed(() => this.films().filter(f => f.rewatch).length);

  public readonly timeline = computed<Count[]>(() => {
    const films = this.films();
    if (this.year() === null) {
      return toBars(this.store.years().slice().reverse().map(y => [String(y), films.filter(f => f.watchedDate.startsWith(String(y))).length]));
    }
    return toBars(MONTHS_SHORT.map((m, i) => [m, films.filter(f => Number(f.watchedDate.slice(5, 7)) === i + 1).length]));
  });

  public readonly ratings = computed<Count[]>(() => {
    const rated = this.films().filter(f => f.rating !== null);
    const steps = [5, 4.5, 4, 3.5, 3, 2.5, 2, 1.5, 1, 0.5];
    return toBars(steps.map(s => [`${s.toFixed(1)} ★`, rated.filter(f => f.rating === s).length]));
  });

  public readonly directors = computed(() => topCounts(this.films().flatMap(f => splitNames(f.director)).filter(d => !/unknown/i.test(d)), 8));

  public readonly categories = computed(() =>
    DIARY_FLAGS.map(f => ({ ...f, slug: flagSlug(f.key), count: this.films().filter(x => x.flags.includes(f.key)).length }))
      .filter(c => c.count > 0)
      .sort((a, b) => b.count - a.count));

  public readonly tags = computed(() => {
    const yearTag = /^\d{4}$/;
    return topCounts(this.films().flatMap(f => f.tags).filter(t => !yearTag.test(t) && !WATCHED_WITH.includes(t.toLowerCase())), 24);
  });

  public readonly company = computed(() => {
    const films = this.films();
    const withSoph = films.filter(f => f.tags.some(t => t.toLowerCase() === 'with soph')).length;
    const alone = films.filter(f => f.tags.some(t => t.toLowerCase() === 'on my own')).length;
    return toBars([['With Soph', withSoph], ['On my own', alone]]);
  });

  public readonly languages = computed(() => topCounts(this.films().map(f => f.foreignLanguage ?? '').filter(Boolean), 6));

  public readonly decades = computed(() => {
    const counts = new Map<number, number>();
    for (const f of this.films()) if (f.year) {
      const d = Math.floor(f.year / 10) * 10;
      counts.set(d, (counts.get(d) ?? 0) + 1);
    }
    return toBars([...counts.entries()].sort((a, b) => b[0] - a[0]).map(([d, n]) => [`${d}s`, n]));
  });
}

function splitNames(value: string | null): string[] {
  return (value ?? '').split(',').map(s => s.trim()).filter(Boolean);
}

function topCounts(values: string[], n: number): Count[] {
  const counts = new Map<string, number>();
  for (const v of values) counts.set(v, (counts.get(v) ?? 0) + 1);
  return toBars([...counts.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, n));
}

function toBars(pairs: Array<[string, number]>): Count[] {
  const max = Math.max(1, ...pairs.map(p => p[1]));
  return pairs.map(([label, count]) => ({ label, count, pct: (count / max) * 100 }));
}
