export type PlanStatus = 'planned' | 'watched' | 'skipped';
export type ViewingType = 'home' | 'cinema';
export type ReleaseKind = 'theatrical' | 'physical';
export type ReleaseStatus = 'confirmed' | 'provisional' | 'unknown';
export type PlanView = 'list' | 'calendar' | 'plans';
export type CalView = 'year' | 'month';
export type SortMode = 'manual' | 'alpha' | 'date' | 'release' | 'status';

/** One planned viewing of a film. A film can be planned many times (rewatches, other years). */
export interface PlanEntry {
  id: number;
  year: number;
  /** 1-12, or null when only assigned to the year. */
  month: number | null;
  /** My planned viewing day (YYYY-MM-DD) — never the release date. */
  viewDate: string | null;
  groupId: number | null;
  sortOrder: number;
  tmdbId: number | null;
  title: string;
  releaseYear: number | null;
  posterPath: string | null;
  status: PlanStatus;
  watchedDate: string | null;
  viewingType: ViewingType;
  isNewRelease: boolean;
  releaseDate: string | null;
  releaseKind: ReleaseKind | null;
  releaseStatus: ReleaseStatus | null;
  releaseManual: boolean;
  notes: string | null;
  diaryId: number | null;
  createdAt: string;
}

/** A named plan: franchise rewatch, director marathon, event... */
export interface PlanGroup {
  id: number;
  year: number;
  /** Month the plan sits in on the Yearly List; null = unscheduled this year. */
  homeMonth: number | null;
  sortOrder: number;
  name: string;
  description: string | null;
  planType: string | null;
  startDate: string | null;
  endDate: string | null;
  releaseTmdbId: number | null;
  releaseTitle: string | null;
  releaseKind: ReleaseKind | null;
  releaseDate: string | null;
  releaseStatus: ReleaseStatus | null;
  releaseManual: boolean;
  artworkPath: string | null;
  createdAt: string;
}

/** A month's theme in a planning year (e.g. January = "M. Night Shyamalan"). */
export interface PlanMonth {
  id: number;
  year: number;
  month: number;
  theme: string | null;
  coverEntryId: number | null;
}

export type PlanEntryDraft = Omit<PlanEntry, 'id' | 'createdAt'>;
export type PlanGroupDraft = Omit<PlanGroup, 'id' | 'createdAt'>;

export interface ReleaseDateInfo {
  date: string | null;
  status: ReleaseStatus;
  source: 'uk' | 'primary' | null;
}

export interface ReleaseInfo {
  tmdbId: number;
  title: string;
  year: string | null;
  posterPath: string | null;
  tmdbStatus: string | null;
  theatrical: ReleaseDateInfo;
  physical: ReleaseDateInfo;
}

export const PLAN_TYPES: { key: string; label: string; icon: string }[] = [
  { key: 'franchise', label: 'Franchise rewatch', icon: 'pi-replay' },
  { key: 'director', label: 'Director marathon', icon: 'pi-user' },
  { key: 'seasonal', label: 'Seasonal event', icon: 'pi-calendar' },
  { key: 'release', label: 'Upcoming release prep', icon: 'pi-ticket' },
  { key: 'awards', label: 'Awards preparation', icon: 'pi-trophy' },
  { key: 'custom', label: 'Custom collection', icon: 'pi-bookmark' },
];

export function planTypeLabel(key: string | null | undefined): string | null {
  return PLAN_TYPES.find(t => t.key === key)?.label ?? null;
}

export function planTypeIcon(key: string | null | undefined): string {
  return PLAN_TYPES.find(t => t.key === key)?.icon ?? 'pi-bookmark';
}

export const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
export const MONTHS_SHORT = MONTHS.map(m => m.slice(0, 3));
export const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

export function monthName(month: number | null): string {
  return month ? MONTHS[month - 1] : 'Unscheduled this year';
}

export function posterUrl(path: string | null | undefined, size: 'w92' | 'w154' | 'w342' = 'w154'): string | null {
  return path ? `https://image.tmdb.org/t/p/${size}${path}` : null;
}

// ── Dates (all local, YYYY-MM-DD strings) ────────────────────
export function pad(n: number): string { return n < 10 ? `0${n}` : String(n); }

export function isoDate(y: number, m: number, d: number): string { return `${y}-${pad(m)}-${pad(d)}`; }

export function todayIso(): string {
  const d = new Date();
  return isoDate(d.getFullYear(), d.getMonth() + 1, d.getDate());
}

export function parseIso(s: string): { y: number; m: number; d: number } {
  return { y: Number(s.slice(0, 4)), m: Number(s.slice(5, 7)), d: Number(s.slice(8, 10)) };
}

export function daysInMonth(y: number, m: number): number { return new Date(y, m, 0).getDate(); }

export function addDays(iso: string, days: number): string {
  const { y, m, d } = parseIso(iso);
  const dt = new Date(y, m - 1, d + days);
  return isoDate(dt.getFullYear(), dt.getMonth() + 1, dt.getDate());
}

export function diffDays(a: string, b: string): number {
  const pa = parseIso(a), pb = parseIso(b);
  return Math.round((Date.UTC(pb.y, pb.m - 1, pb.d) - Date.UTC(pa.y, pa.m - 1, pa.d)) / 86400000);
}

export function formatDate(iso: string | null | undefined, opts: { weekday?: boolean; year?: boolean } = {}): string {
  if (!iso) return '';
  const { y, m, d } = parseIso(iso);
  const dt = new Date(y, m - 1, d);
  return dt.toLocaleDateString('en-GB', {
    weekday: opts.weekday ? 'short' : undefined,
    day: 'numeric',
    month: 'short',
    year: opts.year ? 'numeric' : undefined,
  });
}

/** Same day/month in another year (29 Feb becomes 28 Feb). */
export function shiftToYear(iso: string, year: number): string {
  const { m, d } = parseIso(iso);
  return isoDate(year, m, Math.min(d, daysInMonth(year, m)));
}

/** Evenly spreads n viewings across [start, end] (inclusive), in order. */
export function spreadDates(start: string, end: string, n: number): string[] {
  if (n <= 0) return [];
  const span = Math.max(0, diffDays(start, end));
  if (n === 1) return [start];
  return Array.from({ length: n }, (_, i) => addDays(start, Math.round((i * span) / (n - 1))));
}

/** A sort key that sits between two neighbours (either may be missing). */
export function sortBetween(before: number | null | undefined, after: number | null | undefined): number {
  if (before == null && after == null) return 1000;
  if (before == null) return (after as number) - 1000;
  if (after == null) return before + 1000;
  return (before + after) / 2;
}

export interface Progress { total: number; watched: number; skipped: number; planned: number; pct: number }

export function progressOf(entries: PlanEntry[]): Progress {
  let watched = 0, skipped = 0;
  for (const e of entries) {
    if (e.status === 'watched') watched++;
    else if (e.status === 'skipped') skipped++;
  }
  const total = entries.length;
  const done = watched + skipped;
  return { total, watched, skipped, planned: total - done, pct: total ? Math.round((done / total) * 100) : 0 };
}

export function releaseStatusLabel(status: ReleaseStatus | null | undefined): string {
  switch (status) {
    case 'confirmed': return 'Confirmed';
    case 'provisional': return 'Provisional';
    default: return 'Date unknown';
  }
}

export function releaseKindLabel(kind: ReleaseKind | null | undefined): string {
  return kind === 'physical' ? 'On Blu-ray' : 'In cinemas';
}
