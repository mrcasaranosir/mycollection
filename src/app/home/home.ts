import { Component, computed, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import { DiaryStore } from '../film-diary/diary-store.service';
import { DiaryFilm, StarPart, average, posterUrl, starParts } from '../film-diary/diary-model';
import { SiteNavComponent } from '../site-nav/site-nav';

const MONTHS_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

interface OnThisDay { film: DiaryFilm; yearsAgo: number; stars: StarPart[] }

function localIso(d: Date): string {
  const p = (n: number) => (n < 10 ? `0${n}` : String(n));
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

/** Home: films logged on this date in earlier years, plus a small summary of this year's viewing. */
@Component({
  selector: 'app-home',
  standalone: true,
  imports: [RouterLink, SiteNavComponent],
  templateUrl: './home.html',
  styleUrl: './home.scss',
})
export class HomeComponent {
  public readonly store = inject(DiaryStore);

  private readonly now = new Date();
  public readonly today = localIso(this.now);
  public readonly thisYear = this.now.getFullYear();
  public readonly monthIndex = this.now.getMonth();
  public readonly dateLabel = this.now.toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
  public readonly dayLabel = this.now.toLocaleDateString('en-GB', { day: 'numeric', month: 'long' });
  public readonly greeting = this.now.getHours() < 12 ? 'Good morning' : this.now.getHours() < 18 ? 'Good afternoon' : 'Good evening';

  constructor() {
    void this.store.ensureLoaded();
  }

  /** Films logged on today's day and month in earlier years, newest year first. */
  public readonly onThisDay = computed<OnThisDay[]>(() => {
    const md = this.today.slice(5);
    return this.store.films()
      .filter(f => f.watchedDate.slice(5) === md && Number(f.watchedDate.slice(0, 4)) < this.thisYear)
      .sort((a, b) => b.watchedDate.localeCompare(a.watchedDate) || b.id - a.id)
      .map(film => ({ film, yearsAgo: this.thisYear - Number(film.watchedDate.slice(0, 4)), stars: starParts(film.rating) }));
  });

  /** On-this-day films grouped by the year they were watched. */
  public readonly onThisDayByYear = computed(() => {
    const groups: { year: number; yearsAgo: number; items: OnThisDay[] }[] = [];
    for (const item of this.onThisDay()) {
      const year = Number(item.film.watchedDate.slice(0, 4));
      const g = groups.find(x => x.year === year);
      if (g) g.items.push(item);
      else groups.push({ year, yearsAgo: item.yearsAgo, items: [item] });
    }
    return groups;
  });

  public readonly loggedToday = computed(() => this.store.films().filter(f => f.watchedDate === this.today));

  private readonly yearFilms = computed(() => this.store.films().filter(f => f.watchedDate.startsWith(`${this.thisYear}-`)));
  public readonly watchedThisYear = computed(() => this.yearFilms().length);
  public readonly averageRating = computed(() => average(this.yearFilms().map(f => f.rating).filter((r): r is number => r !== null)));
  public readonly rewatches = computed(() => this.yearFilms().filter(f => f.rewatch).length);
  public readonly firstWatches = computed(() => this.watchedThisYear() - this.rewatches());
  public readonly hours = computed(() => Math.round(this.yearFilms().reduce((s, f) => s + (f.runtime ?? 0), 0) / 60));

  /** Same point last year, for context only (no target). */
  public readonly lastYearToDate = computed(() => {
    const cutoff = `${this.thisYear - 1}-${this.today.slice(5)}`;
    return this.store.films().filter(f => f.watchedDate.startsWith(`${this.thisYear - 1}-`) && f.watchedDate <= cutoff).length;
  });

  public readonly months = computed(() => {
    const counts = new Array(12).fill(0) as number[];
    for (const f of this.yearFilms()) counts[Number(f.watchedDate.slice(5, 7)) - 1]++;
    const max = Math.max(1, ...counts);
    return counts.map((count, i) => ({
      label: MONTHS_SHORT[i], count, pct: Math.round((count / max) * 100), current: i === this.monthIndex, future: i > this.monthIndex,
    }));
  });

  public readonly busiestMonth = computed(() => {
    const m = this.months().filter(x => !x.future);
    const best = m.reduce((a, b) => (b.count > a.count ? b : a), m[0]);
    return best && best.count ? best : null;
  });

  public readonly chartLabel = computed(() =>
    `Films logged each month in ${this.thisYear}: ` + this.months().filter(m => !m.future).map(m => `${m.label} ${m.count}`).join(', '));

  public readonly Math = Math;
  public poster(path: string | null) { return posterUrl(path, 'w154'); }
  public fmtRating(r: number | null) { return r === null ? 'No rating' : `${r} out of 5 stars`; }
}
