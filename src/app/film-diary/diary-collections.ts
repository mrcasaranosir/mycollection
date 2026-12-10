import { Component, computed, inject, input, signal } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { DiaryStore } from './diary-store.service';
import { DIARY_FLAGS, DiaryFilm, DiaryFlag, average, flagFromSlug, flagSlug, formatDate } from './diary-model';
import { PosterComponent, StarsComponent } from './diary-ui';

interface CollectionSummary {
  flag: DiaryFlag;
  slug: string;
  entries: DiaryFilm[];
  films: DiaryFilm[];     // one per film (latest viewing), ranked
  avg: number | null;
}

@Component({
  selector: 'fd-collections',
  standalone: true,
  imports: [RouterLink, StarsComponent, PosterComponent],
  template: `
    <header class="fd-head">
      <div>
        <h1 class="fd-title">Collections</h1>
        <p class="fd-sub">Curated shelves for the films you love.</p>
      </div>
    </header>

    @if (!store.loaded()) {
      <div class="fd-empty"><i class="pi pi-spin pi-spinner"></i><span>Loading…</span></div>
    } @else {
      <div class="fd-shelves">
        @for (c of summaries(); track c.slug) {
          <a class="fd-shelf" [class.is-active]="c.slug === selectedSlug()" [routerLink]="['/diary/collections', c.slug]"
             [style.--tone]="c.flag.tone">
            <div class="fd-shelf__stack">
              @for (f of c.films.slice(0, 3); track f.id; let i = $index) {
                <fd-poster class="fd-shelf__p fd-shelf__p--{{ i }}" [path]="f.posterPath" [title]="f.name" size="w154" />
              }
            </div>
            <span class="fd-shelf__name">{{ c.flag.collection }}</span>
            <span class="fd-shelf__meta"><i class="pi pi-video"></i> {{ c.films.length }} films
              @if (c.avg !== null) { <span class="fd-sep"></span><i class="pi pi-star-fill"></i> {{ c.avg.toFixed(2) }} avg }
            </span>
          </a>
        }
      </div>

      @if (selected(); as c) {
        <section class="fd-panel fd-collection" [style.--tone]="c.flag.tone">
          <header class="fd-collection__head">
            <div>
              <h2 class="fd-h1">{{ c.flag.collection }}</h2>
              <p class="fd-sub">{{ c.flag.blurb }}</p>
            </div>
            <div class="fd-collection__pills">
              <span class="fd-pill"><i class="pi pi-video"></i> {{ c.films.length }} films</span>
              <span class="fd-pill"><i class="pi pi-calendar"></i> {{ c.entries.length }} viewings</span>
              @if (c.avg !== null) { <span class="fd-pill"><i class="pi pi-star-fill"></i> {{ c.avg.toFixed(2) }} average</span> }
            </div>
          </header>

          <nav class="fd-tabs">
            <button [class.is-on]="tab() === 'ranked'" (click)="tab.set('ranked')">Films (ranked)</button>
            <button [class.is-on]="tab() === 'entries'" (click)="tab.set('entries')">Diary entries</button>
            <button [class.is-on]="tab() === 'stats'" (click)="tab.set('stats')">Stats</button>
          </nav>

          @switch (tab()) {
            @case ('ranked') {
              <div class="fd-grid fd-grid--ranked">
                @for (f of c.films; track f.id; let i = $index) {
                  <a class="fd-card" [routerLink]="['/diary/film', f.id]" [title]="f.name">
                    <span class="fd-rank">#{{ i + 1 }}</span>
                    <fd-poster [path]="f.posterPath" [title]="f.name" size="w342" [showTitle]="true" />
                    <div class="fd-card__meta fd-card__meta--center">
                      @if (f.rating) { <span class="fd-card__rating"><i class="pi pi-star-fill"></i> {{ f.rating.toFixed(1) }}</span> }
                      @else { <span class="fd-card__sub">Not rated</span> }
                    </div>
                  </a>
                }
              </div>
            }
            @case ('entries') {
              <div class="fd-list">
                @for (f of c.entries; track f.id) {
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
            @case ('stats') {
              <div class="fd-mini-stats">
                <div class="fd-panel fd-mini">
                  <h3 class="fd-h3">Viewings by year</h3>
                  @for (y of byYear(c); track y.label) {
                    <div class="fd-hbar"><span>{{ y.label }}</span><div><i [style.width.%]="y.pct"></i></div><strong>{{ y.count }}</strong></div>
                  }
                </div>
                <div class="fd-panel fd-mini">
                  <h3 class="fd-h3">Top directors</h3>
                  @for (d of topDirectors(c); track d.label; let i = $index) {
                    <div class="fd-rankrow"><span class="fd-rankrow__n">{{ i + 1 }}</span><span>{{ d.label }}</span><strong>{{ d.count }}</strong></div>
                  } @empty { <p class="fd-sub">No directors recorded.</p> }
                </div>
              </div>
            }
          }
        </section>
      }
    }
  `,
})
export class DiaryCollectionsComponent {
  public readonly store = inject(DiaryStore);
  private readonly router = inject(Router);
  /** From the route: collections/:flag */
  public readonly flag = input<string | undefined>(undefined);
  public readonly tab = signal<'ranked' | 'entries' | 'stats'>('ranked');

  public readonly summaries = computed<CollectionSummary[]>(() => {
    const films = this.store.films();
    return DIARY_FLAGS.map(flag => {
      const entries = films.filter(f => f.flags.includes(flag.key));
      const latest = new Map<string, DiaryFilm>();
      for (const f of entries) {
        const key = `${f.name.toLowerCase()}|${f.year}`;
        if (!latest.has(key)) latest.set(key, f); // entries are newest first
      }
      const ranked = [...latest.values()].sort((a, b) => (b.rating ?? -1) - (a.rating ?? -1) || a.name.localeCompare(b.name));
      const avg = average(ranked.filter(f => f.rating !== null).map(f => f.rating!));
      return { flag, slug: flagSlug(flag.key), entries, films: ranked, avg };
    })
      .filter(c => c.entries.length > 0)
      .sort((a, b) => b.films.length - a.films.length);
  });

  public readonly selected = computed(() => {
    const slug = this.flag();
    const list = this.summaries();
    const wanted = slug ? flagFromSlug(slug) : undefined;
    return list.find(c => c.flag.key === wanted?.key) ?? list[0] ?? null;
  });

  public readonly selectedSlug = computed(() => this.selected()?.slug ?? null);

  public byYear(c: CollectionSummary) {
    const counts = new Map<string, number>();
    for (const f of c.entries) {
      const y = f.watchedDate.slice(0, 4);
      counts.set(y, (counts.get(y) ?? 0) + 1);
    }
    const max = Math.max(1, ...counts.values());
    return [...counts.entries()].sort((a, b) => b[0].localeCompare(a[0]))
      .map(([label, count]) => ({ label, count, pct: (count / max) * 100 }));
  }

  public topDirectors(c: CollectionSummary) {
    const counts = new Map<string, number>();
    for (const f of c.films) for (const d of (f.director ?? '').split(',').map(s => s.trim()).filter(s => s && !/unknown/i.test(s))) {
      counts.set(d, (counts.get(d) ?? 0) + 1);
    }
    return [...counts.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, 8)
      .map(([label, count]) => ({ label, count }));
  }

  public fmt(iso: string) { return formatDate(iso); }
}
