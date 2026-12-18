export interface DiaryFilm {
  id: number;
  watchedDate: string;          // YYYY-MM-DD
  name: string;
  year: number | null;
  director: string | null;
  rating: number | null;        // 0.5 – 5
  rewatch: boolean;
  tags: string[];
  flags: string[];              // names from DIARY_FLAGS that are "Yes"
  foreignLanguage: string | null;
  notes: string | null;
  tmdbId: number | null;
  posterPath: string | null;
  runtime: number | null;       // minutes
  /** TMDb genres, main genre first. Missing on very old or unmatched entries. */
  genres?: string[] | null;
}

export type DiaryFilmDraft = Omit<DiaryFilm, 'id'>;

export interface DiaryFlag {
  /** Name as stored (matches the old sheet's column heading). */
  key: string;
  /** Short label for chips and filters. */
  label: string;
  /** Title used on the Collections page. */
  collection: string;
  blurb: string;
  icon: string;
  /** Accent colour for the collection card. */
  tone: string;
}

export const DIARY_FLAGS: DiaryFlag[] = [
  { key: 'Horror', label: 'Horror', collection: 'Horrorfest', blurb: 'From classic chills to modern nightmares.', icon: 'pi-moon', tone: '#7a1f1f' },
  { key: 'Zombie Film', label: 'Zombie', collection: 'Zombie Films', blurb: 'The dead walk again.', icon: 'pi-users', tone: '#3f4a2a' },
  { key: 'Animation', label: 'Animation', collection: 'Animation', blurb: 'Hand-drawn, stop-motion and CG.', icon: 'pi-palette', tone: '#2a4a6b' },
  { key: 'Foreign Language', label: 'Foreign Language', collection: 'World Cinema', blurb: 'Films not in English.', icon: 'pi-globe', tone: '#2f5a55' },
  { key: 'Netflix Original', label: 'Netflix Original', collection: 'Netflix Originals', blurb: 'Made for the red N.', icon: 'pi-play', tone: '#6b1a1a' },
  { key: 'A24', label: 'A24', collection: 'A24', blurb: 'Indie favourites from A24.', icon: 'pi-star', tone: '#3b3b3b' },
  { key: 'Disney Live Action', label: 'Disney Live Action', collection: 'Disney Live Action', blurb: 'Remakes and originals in live action.', icon: 'pi-sparkles', tone: '#23406e' },
  { key: 'Disney Classic', label: 'Disney Classic', collection: 'Disney Classics', blurb: 'The animated canon.', icon: 'pi-sparkles', tone: '#2b3f7a' },
  { key: 'British Film', label: 'British', collection: 'British Gems', blurb: 'Made in Britain.', icon: 'pi-flag', tone: '#28364d' },
  { key: 'LGBTQ+ Themed', label: 'LGBTQ+', collection: 'LGBTQ+ Stories', blurb: 'Queer stories and characters.', icon: 'pi-heart', tone: '#5a2a5e' },
  { key: 'Best Picture Winner', label: 'Best Picture Winner', collection: 'Best Picture Winners', blurb: 'The Academy’s top prize.', icon: 'pi-trophy', tone: '#6b5216' },
  { key: 'Best Picture Nominee', label: 'Best Picture Nominee', collection: 'Best Picture Nominees', blurb: 'In the running for the big one.', icon: 'pi-trophy', tone: '#5c4519' },
  { key: 'Biopic', label: 'Biopic', collection: 'Biopics', blurb: 'True lives on screen.', icon: 'pi-user', tone: '#4a3a2a' },
  { key: 'Christmas Film', label: 'Christmas', collection: 'Christmas Films', blurb: 'Festive favourites.', icon: 'pi-gift', tone: '#2a4a2e' },
  { key: 'Disney Princess', label: 'Disney Princess', collection: 'Disney Princesses', blurb: 'Once upon a time…', icon: 'pi-crown', tone: '#5a3a6b' },
  { key: 'Happy Madison', label: 'Happy Madison', collection: 'Happy Madison', blurb: 'Adam Sandler and friends.', icon: 'pi-face-smile', tone: '#5a4a1a' },
  { key: 'Blumhouse', label: 'Blumhouse', collection: 'Blumhouse', blurb: 'Low budget, big scares.', icon: 'pi-bolt', tone: '#3a1f3f' },
  { key: 'Pixar', label: 'Pixar', collection: 'Pixar', blurb: 'To infinity and beyond.', icon: 'pi-lightbulb', tone: '#1f4a5a' },
  { key: 'Stephen King Adaptation', label: 'Stephen King', collection: 'Stephen King', blurb: 'Adapted from the master of horror.', icon: 'pi-book', tone: '#4a1f1f' },
  { key: 'Video Game Adaptation', label: 'Video Game', collection: 'Video Game Adaptations', blurb: 'From controller to cinema.', icon: 'pi-desktop', tone: '#1f3a4a' },
  { key: 'Superhero', label: 'Superhero', collection: 'Superhero Marathon', blurb: 'Capes, cowls and multiverses.', icon: 'pi-shield', tone: '#3a2a5e' },
];

export const FLAG_BY_KEY = new Map(DIARY_FLAGS.map(f => [f.key, f]));

/** URL-safe id for a flag, e.g. "Best Picture Nominee" → "best-picture-nominee". */
export function flagSlug(key: string): string {
  return key.toLowerCase().replace(/\+/g, 'plus').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
}

export function flagFromSlug(slug: string): DiaryFlag | undefined {
  return DIARY_FLAGS.find(f => flagSlug(f.key) === slug);
}

export const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
export const MONTHS_SHORT = MONTHS.map(m => m.slice(0, 3));

export function posterUrl(path: string | null | undefined, size: 'w92' | 'w154' | 'w342' | 'w500' = 'w154'): string | null {
  return path ? `https://image.tmdb.org/t/p/${size}${path}` : null;
}

export type StarPart = 'full' | 'half' | 'empty';

export function starParts(rating: number | null | undefined): StarPart[] {
  const r = rating ?? 0;
  return [1, 2, 3, 4, 5].map(i => (r >= i ? 'full' : r >= i - 0.5 ? 'half' : 'empty'));
}

export function formatDate(iso: string, style: 'short' | 'long' = 'short'): string {
  if (!iso) return '';
  const [y, m, d] = iso.split('-').map(Number);
  const date = new Date(y, m - 1, d);
  return date.toLocaleDateString('en-GB', style === 'long'
    ? { day: 'numeric', month: 'long', year: 'numeric' }
    : { day: 'numeric', month: 'short', year: 'numeric' });
}

export function todayIso(): string {
  const now = new Date();
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

export function average(values: number[]): number | null {
  if (values.length === 0) return null;
  return values.reduce((a, b) => a + b, 0) / values.length;
}

/** Newest first: by watched date, then by id (later entries on the same day first). */
export function byWatchedDesc(a: DiaryFilm, b: DiaryFilm): number {
  return b.watchedDate.localeCompare(a.watchedDate) || b.id - a.id;
}
