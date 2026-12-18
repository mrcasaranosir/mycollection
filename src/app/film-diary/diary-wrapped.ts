import { Component, computed, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { DiaryStore } from './diary-store.service';
import { DiaryFilm, MONTHS, MONTHS_SHORT, average, formatDate, posterUrl, starParts, todayIso } from './diary-model';

interface Bar { label: string; count: number; pct: number; share: number; }
interface Highlight { kicker: string; film: DiaryFilm; note: string; }

// ── How you watched ─────────────────────────────────────────
// Tags are matched in lower case. A film counts once, in the first group it matches.
const CINEMA_TAG = /(mbr|odeon|cineworld|showcase|regent|now cinema|cinema trip|imax|film society|vue|picturehouse)/;
const STREAMING: Record<string, string> = {
  'netflix': 'Netflix', 'vpn netflix': 'Netflix', 'disney+': 'Disney+', 'prime video': 'Prime Video',
  'now tv': 'NOW', 'shudder': 'Shudder', 'paramount+': 'Paramount+', 'itvx': 'ITVX', 'mubi': 'MUBI',
  'liongate+': 'Lionsgate+', 'lionsgate+': 'Lionsgate+', 'freevee': 'Freevee', 'youtube': 'YouTube',
  'bbc iplayer': 'BBC iPlayer', 'apple tv+': 'Apple TV+', 'channel 4': 'Channel 4',
};
const VENUE_TAG = /^(odeon|cineworld|showcase|the regent|now cinema|film society|vue|picturehouse)/;
const SHOUTY = new Set(['mbr', 'liv', 'imax', 'odeon', 'now']);

const WAYS: Array<{ key: string; label: string; icon: string; test: (tags: string[]) => boolean }> = [
  { key: 'cinema', label: 'At the cinema', icon: 'pi-ticket', test: t => t.some(x => CINEMA_TAG.test(x)) },
  { key: 'disc', label: 'Blu-ray & 4K', icon: 'pi-circle', test: t => t.some(x => x === 'blu ray' || x === '4k blu ray') },
  { key: 'dvd', label: 'DVD', icon: 'pi-circle-fill', test: t => t.includes('dvd') },
  { key: 'stream', label: 'Streaming', icon: 'pi-play', test: t => t.some(x => x in STREAMING) },
  { key: 'rent', label: 'Rented', icon: 'pi-shopping-cart', test: t => t.some(x => x.includes('rented')) },
  { key: 'digital', label: 'Digitally owned', icon: 'pi-cloud', test: t => t.includes('digitally owned') },
];

@Component({
  selector: 'fd-wrapped',
  standalone: true,
  imports: [RouterLink],
  styleUrl: './diary-wrapped.scss',
  template: `
    <div class="fd-years" role="tablist" aria-label="Year">
      @for (y of store.years(); track y) {
        <button role="tab" [attr.aria-selected]="y === year()" [class.is-active]="y === year()" (click)="year.set(y)">{{ y }}</button>
      }
    </div>

    @if (!store.loaded()) {
      <div class="fd-empty"><i class="pi pi-spin pi-spinner"></i><span>Loading your Wrapped…</span></div>
    } @else if (films().length === 0) {
      <div class="fd-empty"><i class="pi pi-gift"></i><span>No films logged in {{ year() }}.</span></div>
    } @else {
      <!-- Hero -->
      <section class="fw-hero">
        <p class="fw-kicker">Film Diary Wrapped</p>
        <h1 class="fw-hero__title">Your {{ year() }} in film</h1>
        @if (isCurrentYear()) { <p class="fw-hero__sub">So far, up to {{ todayLabel }}</p> }
        <div class="fw-hero__nums">
          <div><span class="fw-num">{{ films().length }}</span><span class="fw-lbl">films</span></div>
          @if (hours()) { <div><span class="fw-num">{{ hours() }}</span><span class="fw-lbl">hours</span></div> }
          <div><span class="fw-num">{{ firstWatches() }}</span><span class="fw-lbl">first watches</span></div>
          <div><span class="fw-num">{{ rewatches() }}</span><span class="fw-lbl">rewatches</span></div>
          @if (avg()) { <div><span class="fw-num">{{ avg() }}<i class="pi pi-star-fill"></i></span><span class="fw-lbl">average rating</span></div> }
        </div>
        @if (versusLast(); as v) { <p class="fw-hero__vs">{{ v }}</p> }
      </section>

      <div class="fw-grid">
        <!-- Top genre -->
        @if (genres().length) {
          <section class="fd-panel fw-card">
            <p class="fw-kicker">Top genre</p>
            <h2 class="fw-big">{{ genres()[0].label }}</h2>
            <p class="fw-note">{{ genres()[0].count }} films · {{ genres()[0].share }}% of your year</p>
            <div class="fw-bars">
              @for (g of genres().slice(1, 9); track g.label) {
                <div class="fd-hbar"><span>{{ g.label }}</span><div><i [style.width.%]="g.pct"></i></div><strong>{{ g.count }}</strong></div>
              }
            </div>
            @if (missingGenres()) { <p class="fw-foot">{{ missingGenres() }} {{ missingGenres() === 1 ? 'film has' : 'films have' }} no genre yet.</p> }
          </section>
        }

        <!-- How you watched -->
        <section class="fd-panel fw-card">
          <p class="fw-kicker">How you watched</p>
          @if (ways()[0]; as top) {
            <h2 class="fw-big">{{ top.label }}</h2>
            <p class="fw-note">{{ top.count }} films · {{ top.share }}%</p>
          }
          <div class="fw-bars">
            @for (w of ways(); track w.label) {
              <div class="fd-hbar"><span>{{ w.label }}</span><div><i [style.width.%]="w.pct"></i></div><strong>{{ w.share }}%</strong></div>
            }
          </div>
          <div class="fw-pair">
            @if (topService(); as s) { <div><span class="fw-lbl">Top streaming service</span><strong>{{ s.label }}</strong><span class="fw-mini">{{ s.count }} films</span></div> }
            @if (topCinema(); as c) { <div><span class="fw-lbl">Favourite cinema</span><strong>{{ c.label }}</strong><span class="fw-mini">{{ c.count }} trips</span></div> }
          </div>
        </section>

        <!-- Who with -->
        @if (company().length) {
          <section class="fd-panel fw-card">
            <p class="fw-kicker">Who you watched with</p>
            <h2 class="fw-big">{{ company()[0].label }}</h2>
            <p class="fw-note">{{ company()[0].count }} films · {{ company()[0].share }}%</p>
            <div class="fw-bars">
              @for (c of company().slice(1); track c.label) {
                <div class="fd-hbar"><span>{{ c.label }}</span><div><i [style.width.%]="c.pct"></i></div><strong>{{ c.count }}</strong></div>
              }
            </div>
          </section>
        }

        <!-- Busiest -->
        <section class="fd-panel fw-card">
          <p class="fw-kicker">Busiest month</p>
          <h2 class="fw-big">{{ busiestMonth().label }}</h2>
          <p class="fw-note">{{ busiestMonth().count }} films</p>
          <div class="fd-bars fw-months">
            @for (b of months(); track b.label) {
              <div class="fd-bars__col" [class.is-top]="b.label === busiestMonth().short">
                <span class="fd-bars__val">{{ b.count || '' }}</span>
                <div class="fd-bars__bar" [style.height.%]="b.pct"></div>
                <span class="fd-bars__label">{{ b.label.charAt(0) }}</span>
              </div>
            }
          </div>
          <div class="fw-pair">
            @if (busiestDay(); as d) { <div><span class="fw-lbl">Biggest day</span><strong>{{ d.count }} films</strong><span class="fw-mini">{{ d.date }}</span></div> }
            @if (streak(); as s) { <div><span class="fw-lbl">Longest streak</span><strong>{{ s.days }} days in a row</strong><span class="fw-mini">{{ s.range }}</span></div> }
          </div>
        </section>

        <!-- Directors and decades -->
        <section class="fd-panel fw-card">
          <p class="fw-kicker">Top director</p>
          @if (directors()[0]; as d) {
            <h2 class="fw-big">{{ d.label }}</h2>
            <p class="fw-note">{{ d.count }} films</p>
          }
          @for (d of directors().slice(1, 6); track d.label; let i = $index) {
            <div class="fd-rankrow"><span class="fd-rankrow__n">{{ i + 2 }}</span><span>{{ d.label }}</span><strong>{{ d.count }} films</strong></div>
          }
        </section>

        <section class="fd-panel fw-card">
          <p class="fw-kicker">Favourite decade</p>
          @if (decades()[0]; as d) {
            <h2 class="fw-big">The {{ d.label }}</h2>
            <p class="fw-note">{{ d.count }} films · {{ d.share }}%</p>
          }
          <div class="fw-bars">
            @for (d of decades().slice(1, 7); track d.label) {
              <div class="fd-hbar"><span>{{ d.label }}</span><div><i [style.width.%]="d.pct"></i></div><strong>{{ d.count }}</strong></div>
            }
          </div>
          @if (newReleases()) { <p class="fw-foot">{{ newReleases() }} of them came out in {{ year() }}.</p> }
        </section>
      </div>

      <!-- Highlights -->
      @if (highlights().length) {
        <section class="fw-section">
          <h2 class="fd-h2">Highlights</h2>
          <div class="fw-highlights">
            @for (h of highlights(); track h.kicker) {
              <a class="fw-hl" [routerLink]="['/diary/film', h.film.id]">
                <div class="fd-poster">
                  @if (poster(h.film); as src) { <img [src]="src" [alt]="h.film.name" loading="lazy" /> }
                  @else { <div class="fd-poster--empty"><i class="pi pi-image"></i></div> }
                </div>
                <div class="fw-hl__meta">
                  <span class="fw-kicker">{{ h.kicker }}</span>
                  <strong>{{ h.film.name }}</strong>
                  <span class="fw-mini">{{ h.note }}</span>
                </div>
              </a>
            }
          </div>
        </section>
      }

      @if (fiveStars().length) {
        <section class="fw-section">
          <h2 class="fd-h2">Your {{ topRating() }}-star films <span class="fw-count">{{ fiveStars().length }}</span></h2>
          <div class="fw-strip">
            @for (f of fiveStars(); track f.id) {
              <a class="fw-strip__item" [routerLink]="['/diary/film', f.id]" [title]="f.name">
                <div class="fd-poster">
                  @if (poster(f); as src) { <img [src]="src" [alt]="f.name" loading="lazy" /> }
                  @else { <div class="fd-poster--empty"><span>{{ f.name }}</span></div> }
                </div>
              </a>
            }
          </div>
        </section>
      }

      <!-- Every film -->
      <section class="fw-section">
        <h2 class="fd-h2">Every film of {{ year() }} <span class="fw-count">{{ films().length }}</span></h2>
        <p class="fd-sub">In the order you watched them.</p>
        <ol class="fw-all">
          @for (f of films(); track f.id; let i = $index) {
            <li>
              <a [routerLink]="['/diary/film', f.id]">
                <span class="fw-all__n">{{ i + 1 }}</span>
                <div class="fd-poster">
                  @if (poster(f); as src) { <img [src]="src" [alt]="''" loading="lazy" /> }
                  @else { <div class="fd-poster--empty"><span>{{ f.name }}</span></div> }
                </div>
                <span class="fw-all__title">{{ f.name }}</span>
                <span class="fw-all__sub">
                  {{ short(f.watchedDate) }}
                  @if (f.rating !== null) { · {{ f.rating }}<i class="pi pi-star-fill"></i> }
                  @if (f.rewatch) { · <i class="pi pi-sync" aria-label="Rewatch"></i> }
                </span>
              </a>
            </li>
          }
        </ol>
      </section>
    }
  `,
})
export class DiaryWrappedComponent {
  public readonly store = inject(DiaryStore);
  public readonly year = signal<number>(new Date().getFullYear());
  public readonly todayLabel = formatDate(todayIso(), 'long');

  constructor() {
    void this.store.ensureLoaded().then(() => {
      const years = this.store.years();
      if (!years.includes(this.year()) && years.length) this.year.set(years[0]);
    });
  }

  /** The chosen year's films, oldest first. */
  public readonly films = computed<DiaryFilm[]>(() => {
    const y = String(this.year());
    return this.store.films()
      .filter(f => f.watchedDate.startsWith(y))
      .slice()
      .sort((a, b) => a.watchedDate.localeCompare(b.watchedDate) || a.id - b.id);
  });

  public readonly isCurrentYear = computed(() => this.year() === new Date().getFullYear());

  public readonly hours = computed(() => {
    const mins = this.films().reduce((s, f) => s + (f.runtime ?? 0), 0);
    return mins ? Math.round(mins / 60).toLocaleString('en-GB') : null;
  });
  public readonly rewatches = computed(() => this.films().filter(f => f.rewatch).length);
  public readonly firstWatches = computed(() => this.films().length - this.rewatches());
  public readonly avg = computed(() => {
    const a = average(this.films().filter(f => f.rating !== null).map(f => f.rating!));
    return a === null ? null : a.toFixed(2);
  });

  /** Compared with the year before — for the current year, only up to the same date. */
  public readonly versusLast = computed(() => {
    const y = this.year();
    const prev = String(y - 1);
    if (!this.store.years().includes(y - 1)) return null;
    const cutoff = this.isCurrentYear() ? prev + todayIso().slice(4) : prev + '-12-31';
    const before = this.store.films().filter(f => f.watchedDate.startsWith(prev) && f.watchedDate <= cutoff).length;
    const diff = this.films().length - before;
    const when = this.isCurrentYear() ? `by this date in ${prev}` : `in ${prev}`;
    if (diff === 0) return `The same number as ${when}.`;
    return `${Math.abs(diff)} ${diff > 0 ? 'more' : 'fewer'} than ${when} (${before}).`;
  });

  // ── Genres ──
  public readonly genres = computed(() => toBars(count(this.films().flatMap(f => f.genres ?? [])), this.films().length));
  public readonly missingGenres = computed(() => this.films().filter(f => !f.genres?.length).length);

  // ── How you watched ──
  public readonly ways = computed(() => {
    const counts = new Map<string, number>();
    let other = 0;
    for (const f of this.films()) {
      const tags = f.tags.map(t => t.toLowerCase());
      const way = WAYS.find(w => w.test(tags));
      if (way) counts.set(way.label, (counts.get(way.label) ?? 0) + 1); else other++;
    }
    const pairs = WAYS.map(w => [w.label, counts.get(w.label) ?? 0] as [string, number]).filter(p => p[1] > 0);
    pairs.sort((a, b) => b[1] - a[1]);
    if (other) pairs.push(['Not tagged', other]);
    return toBars(pairs, this.films().length);
  });

  public readonly topService = computed(() => {
    const names = this.films().flatMap(f => {
      const hit = f.tags.map(t => STREAMING[t.toLowerCase()]).find(Boolean);
      return hit ? [hit] : [];
    });
    return count(names)[0] ? { label: count(names)[0][0], count: count(names)[0][1] } : null;
  });

  public readonly topCinema = computed(() => {
    const venues = this.films().flatMap(f => f.tags.filter(t => VENUE_TAG.test(t.toLowerCase())).slice(0, 1)).map(venueName);
    const top = count(venues)[0];
    return top ? { label: top[0], count: top[1] } : null;
  });

  // ── Company ──
  public readonly company = computed(() => {
    const names = this.films().flatMap(f => f.tags
      .map(t => t.toLowerCase())
      .filter(t => t === 'on my own' || t.startsWith('with '))
      .map(t => t === 'on my own' ? 'On my own' : 'With ' + capitalise(t.slice(5))));
    return toBars(count(names), this.films().length);
  });

  // ── When ──
  public readonly months = computed(() => {
    const pairs = MONTHS_SHORT.map((m, i) => [m, this.films().filter(f => Number(f.watchedDate.slice(5, 7)) === i + 1).length] as [string, number]);
    return toBars(pairs, this.films().length);
  });
  public readonly busiestMonth = computed(() => {
    const ms = this.months();
    let best = 0;
    ms.forEach((m, i) => { if (m.count > ms[best].count) best = i; });
    return { label: MONTHS[best], short: MONTHS_SHORT[best], count: ms[best].count };
  });
  public readonly busiestDay = computed(() => {
    const top = count(this.films().map(f => f.watchedDate))[0];
    return top && top[1] > 1 ? { date: formatDate(top[0], 'long'), count: top[1] } : null;
  });
  public readonly streak = computed(() => {
    const days = [...new Set(this.films().map(f => f.watchedDate))].sort();
    let best = { days: 0, start: '', end: '' };
    let start = 0;
    for (let i = 1; i <= days.length; i++) {
      if (i < days.length && dayDiff(days[i - 1], days[i]) === 1) continue;
      const len = i - start;
      if (len > best.days) best = { days: len, start: days[start], end: days[i - 1] };
      start = i;
    }
    return best.days > 1 ? { days: best.days, range: `${formatDate(best.start)} – ${formatDate(best.end)}` } : null;
  });

  // ── Who made them ──
  public readonly directors = computed(() => toBars(
    count(this.films().flatMap(f => (f.director ?? '').split(',').map(s => s.trim()).filter(d => d && !/unknown/i.test(d)))),
    this.films().length));
  public readonly decades = computed(() => toBars(
    count(this.films().filter(f => f.year).map(f => `${Math.floor(f.year! / 10) * 10}s`)),
    this.films().length));
  public readonly newReleases = computed(() => this.films().filter(f => f.year === this.year()).length);

  // ── Highlights ──
  public readonly topRating = computed(() => Math.max(0, ...this.films().map(f => f.rating ?? 0)));
  public readonly fiveStars = computed(() => {
    const top = this.topRating();
    return top >= 4 ? this.films().filter(f => f.rating === top) : [];
  });

  public readonly highlights = computed<Highlight[]>(() => {
    const films = this.films();
    if (!films.length) return [];
    const out: Highlight[] = [];
    out.push({ kicker: 'First film of the year', film: films[0], note: formatDate(films[0].watchedDate, 'long') });
    const last = films[films.length - 1];
    if (last !== films[0]) out.push({ kicker: this.isCurrentYear() ? 'Most recent' : 'Last film of the year', film: last, note: formatDate(last.watchedDate, 'long') });

    const longest = films.filter(f => f.runtime).reduce<DiaryFilm | null>((a, b) => (!a || b.runtime! > a.runtime! ? b : a), null);
    if (longest) out.push({ kicker: 'Longest film', film: longest, note: `${Math.floor(longest.runtime! / 60)}h ${longest.runtime! % 60}m` });

    const oldest = films.filter(f => f.year).reduce<DiaryFilm | null>((a, b) => (!a || b.year! < a.year! ? b : a), null);
    if (oldest) out.push({ kicker: 'Oldest film', film: oldest, note: `Released ${oldest.year}` });

    const byFilm = new Map<string, DiaryFilm[]>();
    for (const f of films) {
      const k = f.tmdbId ? String(f.tmdbId) : `${f.name.toLowerCase()}|${f.year}`;
      byFilm.set(k, [...(byFilm.get(k) ?? []), f]);
    }
    const most = [...byFilm.values()].sort((a, b) => b.length - a.length)[0];
    if (most && most.length > 1) out.push({ kicker: 'Most watched', film: most[most.length - 1], note: `${most.length} times this year` });

    const rated = films.filter(f => f.rating !== null);
    const lowest = rated.reduce<DiaryFilm | null>((a, b) => (!a || b.rating! < a.rating! ? b : a), null);
    if (lowest && rated.length > 5 && lowest.rating! <= 2) out.push({ kicker: 'Lowest rated', film: lowest, note: `${lowest.rating} stars` });
    return out;
  });

  public poster(f: DiaryFilm): string | null { return posterUrl(f.posterPath, 'w154'); }
  public short(iso: string): string { return formatDate(iso).replace(/ \d{4}$/, ''); }
  public stars = starParts;
}

function count(values: string[]): Array<[string, number]> {
  const m = new Map<string, number>();
  for (const v of values) m.set(v, (m.get(v) ?? 0) + 1);
  return [...m.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
}

function toBars(pairs: Array<[string, number]>, total: number): Bar[] {
  const max = Math.max(1, ...pairs.map(p => p[1]));
  return pairs.map(([label, n]) => ({ label, count: n, pct: (n / max) * 100, share: total ? Math.round((n / total) * 100) : 0 }));
}

function capitalise(s: string): string {
  return s.replace(/\b\w/g, c => c.toUpperCase());
}

function venueName(tag: string): string {
  return tag.toLowerCase().split(/\s+/).map(w => (SHOUTY.has(w) ? w.toUpperCase() : capitalise(w))).join(' ');
}

function dayDiff(a: string, b: string): number {
  return Math.round((Date.parse(b + 'T12:00:00Z') - Date.parse(a + 'T12:00:00Z')) / 86400000);
}
