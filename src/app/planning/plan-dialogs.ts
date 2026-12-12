import { Component, computed, effect, inject, signal, untracked } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { SupabaseService } from '../supabase.service';
import { PosterService, MovieMatch } from '../poster.service';
import { DiaryStore } from '../film-diary/diary-store.service';
import {
  MONTHS, PLAN_TYPES, PlanEntry, PlanEntryDraft, PlanGroup, ReleaseInfo, ReleaseKind, ReleaseStatus,
  addDays, daysInMonth, formatDate, isoDate, parseIso, posterUrl, releaseKindLabel, releaseStatusLabel, spreadDates, todayIso,
} from './plan-model';
import { PlanStore, emptyEntryDraft, emptyGroupDraft } from './plan-store.service';
import { PlanUi } from './plan-ui.service';

type Source = 'bluray' | 'wishlist' | 'diary' | 'planner' | 'tmdb';

interface Candidate {
  key: string;
  tmdbId: number | null;
  title: string;
  year: number | null;
  posterPath: string | null;
  sources: Source[];
  diaryCount: number;
}

const SOURCE_LABEL: Record<Source, string> = {
  bluray: 'My Blu-rays', wishlist: 'Wishlist', diary: 'Film Diary', planner: 'In planner', tmdb: 'TMDb',
};

function norm(s: string): string {
  return s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/&/g, 'and').replace(/[^a-z0-9]/g, '');
}

function keyFor(tmdbId: number | null, title: string, year: number | null): string {
  return tmdbId ? `t${tmdbId}` : `n${norm(title)}|${year ?? ''}`;
}

function yearOptions(current: number, known: number[]): number[] {
  const now = new Date().getFullYear();
  const set = new Set<number>([current, ...known]);
  for (let y = now - 1; y <= now + 5; y++) set.add(y);
  return [...set].sort((a, b) => a - b);
}

// ─────────────────────────────────────────────────────────────
// Add films
// ─────────────────────────────────────────────────────────────
@Component({
  selector: 'pl-add-dialog',
  standalone: true,
  imports: [FormsModule],
  template: `
    <div class="pl-modal-backdrop" (click)="close()"></div>
    <div class="pl-modal pl-modal--wide" role="dialog" aria-modal="true" aria-labelledby="pl-add-title">
      <header class="pl-modal__head">
        <h2 id="pl-add-title">Add films to your planner</h2>
        <button type="button" class="pl-icon-btn" (click)="close()" aria-label="Close"><i class="pi pi-times"></i></button>
      </header>

      <div class="pl-modal__body pl-add">
        <div class="pl-add__search">
          <i class="pi pi-search"></i>
          <input type="search" [ngModel]="query()" (ngModelChange)="onQuery($event)" placeholder="Search your Blu-rays, wishlist, diary and TMDb…" autofocus aria-label="Search films" />
          @if (tmdbLoading()) { <i class="pi pi-spin pi-spinner"></i> }
        </div>
        <div class="pl-seg pl-seg--small" role="group" aria-label="Where to search">
          @for (s of sourceTabs; track s.key) {
            <button type="button" [class.is-on]="source() === s.key" (click)="source.set(s.key)">{{ s.label }}</button>
          }
        </div>

        <div class="pl-add__results" role="list">
          @if (!query().trim() && !selectedList().length) {
            <p class="pl-muted pl-add__hint">Start typing a title. Films you own, have wishlisted or have logged are listed first, so the planner reuses the same film records. You can tick several at once.</p>
          }
          @if (loadingLocal()) { <p class="pl-muted"><i class="pi pi-spin pi-spinner"></i> Loading your collection…</p> }
          @for (c of results(); track c.key) {
            <label class="pl-add__item" role="listitem" [class.is-on]="selected().has(c.key)">
              <input type="checkbox" [checked]="selected().has(c.key)" (change)="toggle(c)" />
              <span class="pl-add__poster">@if (poster(c.posterPath); as src) { <img [src]="src" alt="" loading="lazy" /> } @else { <i class="pi pi-video"></i> }</span>
              <span class="pl-add__text">
                <span class="pl-row__title">{{ c.title }} @if (c.year) { <span class="pl-row__year">{{ c.year }}</span> }</span>
                <span class="pl-row__meta">
                  @for (s of c.sources; track s) { <span class="pl-badge pl-badge--src">{{ srcLabel(s) }}</span> }
                  @if (c.diaryCount) { <span class="pl-meta pl-meta--muted">Logged {{ c.diaryCount }}×</span> }
                </span>
              </span>
            </label>
          }
          @if (query().trim().length >= 2 && !results().length && !tmdbLoading()) {
            <p class="pl-muted">No films found for “{{ query() }}”.
              <button type="button" class="pl-link-btn" (click)="addManual()">Add “{{ query() }}” by hand</button></p>
          }
          @if (tmdbError()) { <p class="pl-muted">TMDb couldn’t be searched just now — your own films are still listed, or add one by hand.</p> }
        </div>

        @if (selectedList().length) {
          <div class="pl-add__chosen">
            <span class="pl-muted">Adding, in this order:</span>
            @for (c of selectedList(); track c.key) {
              <span class="pl-chip">{{ c.title }}@if (c.year) { ({{ c.year }}) }<button type="button" (click)="toggle(c)" [attr.aria-label]="'Remove ' + c.title"><i class="pi pi-times"></i></button></span>
            }
          </div>
        }

        <div class="pl-form-grid">
          <label class="pl-field"><span>Year</span>
            <select class="pl-select" [ngModel]="year()" (ngModelChange)="setYear(+$event)">
              @for (y of years(); track y) { <option [ngValue]="y">{{ y }}</option> }
            </select>
          </label>
          <label class="pl-field"><span>Month <em>(optional)</em></span>
            <select class="pl-select" [ngModel]="month()" (ngModelChange)="setMonth($event)">
              <option [ngValue]="null">No month yet</option>
              @for (m of months; track $index) { <option [ngValue]="$index + 1">{{ m }}</option> }
            </select>
          </label>
          <label class="pl-field"><span>Viewing date <em>(optional)</em></span>
            <input type="date" class="pl-input" [ngModel]="date()" (ngModelChange)="setDate($event)" [min]="year() + '-01-01'" [max]="year() + '-12-31'" />
          </label>
          <label class="pl-field"><span>Plan</span>
            @if (year() === store.year()) {
              <select class="pl-select" [ngModel]="groupChoice()" (ngModelChange)="groupChoice.set($event)">
                <option [ngValue]="''">None (standalone)</option>
                @for (g of store.groups(); track g.id) { <option [ngValue]="String(g.id)">{{ g.name }}</option> }
                <option [ngValue]="'new'">+ New plan…</option>
              </select>
            } @else {
              <select class="pl-select" [ngModel]="groupChoice()" (ngModelChange)="groupChoice.set($event)">
                <option [ngValue]="''">None (standalone)</option>
                <option [ngValue]="'new'">+ New plan…</option>
              </select>
            }
          </label>
          @if (groupChoice() === 'new') {
            <label class="pl-field pl-field--wide"><span>New plan name</span>
              <input class="pl-input" [ngModel]="newGroupName()" (ngModelChange)="newGroupName.set($event)" placeholder="e.g. Oscars preparation" />
            </label>
          }
          <div class="pl-field"><span>Viewing</span>
            <div class="pl-seg pl-seg--small" role="group" aria-label="Viewing type">
              <button type="button" [class.is-on]="viewingType() === 'home'" (click)="viewingType.set('home')"><i class="pi pi-home"></i>Home</button>
              <button type="button" [class.is-on]="viewingType() === 'cinema'" (click)="viewingType.set('cinema')"><i class="pi pi-ticket"></i>Cinema</button>
            </div>
          </div>
          <label class="pl-field pl-field--wide"><span>Notes <em>(optional)</em></span>
            <input class="pl-input" [ngModel]="notes()" (ngModelChange)="notes.set($event)" placeholder="e.g. IMAX, with Sophie…" />
          </label>
        </div>
      </div>

      <footer class="pl-modal__foot">
        <button type="button" class="pl-btn pl-btn--ghost" (click)="close()">Cancel</button>
        <button type="button" class="pl-btn pl-btn--primary" (click)="submit()" [disabled]="!canSubmit() || busy()">
          @if (busy()) { <i class="pi pi-spin pi-spinner"></i> }
          Add {{ selectedList().length || '' }} {{ selectedList().length === 1 ? 'film' : 'films' }}
        </button>
      </footer>
    </div>
  `,
})
export class PlanAddDialogComponent {
  public readonly store = inject(PlanStore);
  public readonly ui = inject(PlanUi);
  private readonly supabase = inject(SupabaseService);
  private readonly posters = inject(PosterService);
  private readonly diary = inject(DiaryStore);
  public readonly months = MONTHS;
  public readonly String = String;

  public readonly sourceTabs: { key: Source | 'all'; label: string }[] = [
    { key: 'all', label: 'Everywhere' }, { key: 'bluray', label: 'My Blu-rays' }, { key: 'wishlist', label: 'Wishlist' },
    { key: 'diary', label: 'Film Diary' }, { key: 'tmdb', label: 'TMDb' },
  ];

  public readonly query = signal('');
  public readonly source = signal<Source | 'all'>('all');
  public readonly selected = signal<Map<string, Candidate>>(new Map());
  public readonly local = signal<Candidate[]>([]);
  public readonly loadingLocal = signal(true);
  public readonly tmdb = signal<Candidate[]>([]);
  public readonly tmdbLoading = signal(false);
  public readonly tmdbError = signal(false);
  public readonly busy = signal(false);

  private readonly preset = this.ui.addOpen() ?? {};
  public readonly year = signal(this.preset.date ? parseIso(this.preset.date).y : this.store.year());
  public readonly month = signal<number | null>(this.preset.date ? parseIso(this.preset.date).m : this.preset.month !== undefined ? this.preset.month : this.ui.defaultMonth());
  public readonly date = signal(this.preset.date ?? '');
  public readonly groupChoice = signal(this.preset.groupId ? String(this.preset.groupId) : '');
  public readonly newGroupName = signal('');
  public readonly viewingType = signal<'home' | 'cinema'>(this.preset.release && this.preset.releaseKind !== 'physical' ? 'cinema' : 'home');
  public readonly notes = signal('');
  public readonly years = computed(() => yearOptions(this.store.year(), this.store.knownYears()));

  private searchTimer: ReturnType<typeof setTimeout> | null = null;
  private searchSeq = 0;

  constructor() {
    void this.loadLocal();
    const r = this.preset.release;
    if (r) {
      const c: Candidate = { key: keyFor(r.tmdbId, r.title, null), tmdbId: r.tmdbId, title: r.title, year: r.year ? Number(r.year) : null, posterPath: r.posterPath, sources: ['tmdb'], diaryCount: 0 };
      this.selected.set(new Map([[c.key, c]]));
    }
  }

  public readonly selectedList = computed(() => [...this.selected().values()]);
  public readonly canSubmit = computed(() => this.selectedList().length > 0 && (this.groupChoice() !== 'new' || !!this.newGroupName().trim()));

  public readonly results = computed<Candidate[]>(() => {
    const q = norm(this.query());
    const src = this.source();
    const merged = new Map<string, Candidate>();
    if (q.length >= 1) {
      for (const c of this.local()) {
        if (!norm(c.title).includes(q)) continue;
        merged.set(c.key, { ...c, sources: [...c.sources] });
      }
    }
    for (const c of this.tmdb()) {
      const hit = merged.get(c.key);
      if (hit) { if (!hit.sources.includes('tmdb')) hit.sources.push('tmdb'); hit.posterPath ??= c.posterPath; }
      else merged.set(c.key, { ...c, sources: [...c.sources] });
    }
    let list = [...merged.values()];
    if (src !== 'all') list = list.filter(c => c.sources.includes(src));
    const rank = (c: Candidate) => (c.sources.some(s => s !== 'tmdb') ? 0 : 1);
    const exact = (c: Candidate) => (norm(c.title) === q ? 0 : norm(c.title).startsWith(q) ? 1 : 2);
    return list.sort((a, b) => exact(a) - exact(b) || rank(a) - rank(b) || (b.year ?? 0) - (a.year ?? 0)).slice(0, 40);
  });

  public poster(p: string | null) { return posterUrl(p, 'w92'); }
  public srcLabel(s: Source) { return SOURCE_LABEL[s]; }

  public close() { this.ui.addOpen.set(null); }

  public setYear(y: number) {
    this.year.set(y);
    if (this.date() && parseIso(this.date()).y !== y) this.date.set('');
    if (y !== this.store.year() && this.groupChoice() !== 'new') this.groupChoice.set('');
  }

  public setMonth(m: number | null) {
    this.month.set(m);
    if (this.date() && (m == null || parseIso(this.date()).m !== m)) this.date.set('');
  }

  public setDate(d: string) {
    this.date.set(d || '');
    if (d) { const p = parseIso(d); this.year.set(p.y); this.month.set(p.m); }
  }

  public toggle(c: Candidate) {
    this.selected.update(m => { const n = new Map(m); n.has(c.key) ? n.delete(c.key) : n.set(c.key, c); return n; });
  }

  public addManual() {
    const title = this.query().trim();
    if (!title) return;
    const c: Candidate = { key: keyFor(null, title, null), tmdbId: null, title, year: null, posterPath: null, sources: [], diaryCount: 0 };
    this.selected.update(m => new Map(m).set(c.key, c));
  }

  public onQuery(q: string) {
    this.query.set(q);
    if (this.searchTimer) clearTimeout(this.searchTimer);
    const seq = ++this.searchSeq;
    if (q.trim().length < 2) { this.tmdb.set([]); this.tmdbLoading.set(false); return; }
    this.searchTimer = setTimeout(async () => {
      this.tmdbLoading.set(true);
      this.tmdbError.set(false);
      let matches: MovieMatch[] = [];
      try { matches = await this.posters.searchMovies(q.trim()); } catch { this.tmdbError.set(true); }
      if (seq !== this.searchSeq) return;
      this.tmdbLoading.set(false);
      this.tmdb.set(matches.map(m => ({
        key: keyFor(m.tmdbId, m.title, null), tmdbId: m.tmdbId, title: m.title, year: m.year ? Number(m.year) : null,
        posterPath: m.posterPath, sources: ['tmdb'] as Source[], diaryCount: 0,
      })));
    }, 350);
  }

  private async loadLocal() {
    const merged = new Map<string, Candidate>();
    const add = (tmdbId: number | null, title: string, year: number | null, posterPath: string | null, source: Source) => {
      if (!title?.trim()) return;
      const key = keyFor(tmdbId, title, year);
      const hit = merged.get(key);
      if (hit) {
        if (!hit.sources.includes(source)) hit.sources.push(source);
        hit.posterPath ??= posterPath;
        if (source === 'diary') hit.diaryCount++;
      } else {
        merged.set(key, { key, tmdbId, title: title.trim(), year, posterPath, sources: [source], diaryCount: source === 'diary' ? 1 : 0 });
      }
    };
    try {
      const client = await this.supabase.getClient();
      if (client) {
        const { data } = await client.from(this.supabase.stateTable).select('collection_key, movies')
          .in('collection_key', ['bluray-collection', 'bluray-wishlist']);
        for (const row of (data ?? []) as { collection_key: string; movies: unknown }[]) {
          const source: Source = row.collection_key === 'bluray-wishlist' ? 'wishlist' : 'bluray';
          for (const m of (Array.isArray(row.movies) ? row.movies : []) as Record<string, unknown>[]) {
            const year = Number(m['releaseYear']) || null;
            add(typeof m['tmdbId'] === 'number' ? m['tmdbId'] : null, String(m['title'] ?? ''), year, (m['posterPath'] as string) ?? null, source);
          }
        }
      }
      for (const e of this.store.entries()) add(e.tmdbId, e.title, e.releaseYear, e.posterPath, 'planner');
      await this.diary.ensureLoaded();
      for (const f of this.diary.films()) add(f.tmdbId, f.name, f.year, f.posterPath, 'diary');
    } catch (err) {
      console.warn('Planner: could not load your films for search', err);
    }
    this.local.set([...merged.values()]);
    this.loadingLocal.set(false);
  }

  public async submit() {
    if (!this.canSubmit() || this.busy()) return;
    this.busy.set(true);
    const year = this.year();
    const month = this.month();
    let groupId: number | null = this.groupChoice() && this.groupChoice() !== 'new' ? Number(this.groupChoice()) : null;
    if (this.groupChoice() === 'new') {
      const draft = { ...emptyGroupDraft(year), name: this.newGroupName().trim(), homeMonth: month, sortOrder: year === this.store.year() ? this.store.endOfMonth(month) : 1000 };
      const g = await this.store.createGroup(draft, null);
      if (!g) { this.busy.set(false); return; }
      groupId = g.id;
    }

    const list = this.selectedList();
    const thisYear = new Date().getFullYear();
    const isNew = (c: Candidate) => c.tmdbId != null && (c.year == null || c.year >= thisYear);
    const infos = await this.store.fetchReleaseInfo(list.filter(isNew).map(c => c.tmdbId as number));
    let base = groupId != null ? this.store.endOfGroup(groupId) : (year === this.store.year() ? this.store.endOfMonth(month) : 1000);
    const presetKind = this.ui.addOpen()?.releaseKind ?? 'theatrical';

    const drafts: PlanEntryDraft[] = list.map(c => {
      const info = c.tmdbId != null ? infos.get(c.tmdbId) : undefined;
      const fresh = isNew(c);
      const kind: ReleaseKind = this.preset.release?.tmdbId === c.tmdbId ? presetKind : 'theatrical';
      const d: PlanEntryDraft = {
        ...emptyEntryDraft(year), month, viewDate: this.date() || null, groupId, sortOrder: base,
        tmdbId: c.tmdbId, title: c.title, releaseYear: c.year ?? (info?.year ? Number(info.year) : null), posterPath: c.posterPath ?? info?.posterPath ?? null,
        viewingType: this.viewingType(), notes: this.notes().trim() || null, isNewRelease: fresh,
        releaseKind: fresh ? kind : null, releaseDate: fresh && info ? info[kind].date : null, releaseStatus: fresh ? (info ? info[kind].status : 'unknown') : null,
      };
      base += 1000;
      return d;
    });
    const created = await this.store.addEntries(drafts, `Added ${drafts.length === 1 ? drafts[0].title : drafts.length + ' films'}`);
    this.busy.set(false);
    if (created.length) {
      if (year !== this.store.year()) this.store.toast(`Added to ${year} — switch year to see ${created.length === 1 ? 'it' : 'them'}.`);
      this.close();
    }
  }
}

// ─────────────────────────────────────────────────────────────
// Planning details for one viewing
// ─────────────────────────────────────────────────────────────
@Component({
  selector: 'pl-entry-dialog',
  standalone: true,
  imports: [FormsModule],
  template: `
    @if (entry(); as e) {
      <div class="pl-modal-backdrop" (click)="close()"></div>
      <div class="pl-modal" role="dialog" aria-modal="true" aria-labelledby="pl-entry-title">
        <header class="pl-modal__head pl-entry-head">
          <span class="pl-entry-head__poster">@if (poster(); as src) { <img [src]="src" alt="" /> } @else { <i class="pi pi-video"></i> }</span>
          <div>
            <h2 id="pl-entry-title">{{ e.title }} @if (e.releaseYear) { <span class="pl-row__year">{{ e.releaseYear }}</span> }</h2>
            <p class="pl-muted">{{ groupName() || 'Standalone' }} · {{ monthLabel(e.month) }} {{ e.year }}</p>
            @if (diaryNote()) { <p class="pl-muted"><i class="pi pi-book"></i> {{ diaryNote() }}</p> }
          </div>
          <button type="button" class="pl-icon-btn" (click)="close()" aria-label="Close"><i class="pi pi-times"></i></button>
        </header>

        <div class="pl-modal__body">
          <div class="pl-field"><span>Status of this viewing</span>
            <div class="pl-seg" role="group" aria-label="Status">
              <button type="button" [class.is-on]="status() === 'planned'" (click)="status.set('planned')"><i class="pi pi-circle"></i>Planned</button>
              <button type="button" [class.is-on]="status() === 'watched'" (click)="setWatched()"><i class="pi pi-check"></i>Watched</button>
              <button type="button" [class.is-on]="status() === 'skipped'" (click)="status.set('skipped')"><i class="pi pi-forward"></i>Skipped</button>
            </div>
          </div>
          @if (status() === 'watched') {
            <div class="pl-form-grid">
              <label class="pl-field"><span>Watched on</span><input type="date" class="pl-input" [ngModel]="watchedDate()" (ngModelChange)="watchedDate.set($event)" /></label>
              @if (!e.diaryId) {
                <label class="pl-toggle pl-field--wide"><input type="checkbox" [ngModel]="logDiary()" (ngModelChange)="logDiary.set($event)" /><span>Also log it in my Film Diary</span></label>
              }
            </div>
          }

          <div class="pl-form-grid">
            <label class="pl-field"><span>Month</span>
              <select class="pl-select" [ngModel]="month()" (ngModelChange)="setMonth($event)">
                <option [ngValue]="null">No month yet</option>
                @for (m of months; track $index) { <option [ngValue]="$index + 1">{{ m }}</option> }
              </select>
            </label>
            <label class="pl-field"><span>Viewing date</span>
              <span class="pl-inline">
                <input type="date" class="pl-input" [ngModel]="viewDate()" (ngModelChange)="setDate($event)" />
                @if (viewDate()) { <button type="button" class="pl-icon-btn" (click)="viewDate.set('')" aria-label="Clear date" title="Clear date"><i class="pi pi-times"></i></button> }
              </span>
              @if (!viewDate()) { <em class="pl-muted">Date unassigned</em> }
            </label>
            <label class="pl-field"><span>Plan</span>
              <select class="pl-select" [ngModel]="groupId()" (ngModelChange)="groupId.set($event)">
                <option [ngValue]="null">None (standalone)</option>
                @for (g of store.groups(); track g.id) { <option [ngValue]="g.id">{{ g.name }}</option> }
              </select>
            </label>
            <div class="pl-field"><span>Viewing</span>
              <div class="pl-seg pl-seg--small" role="group" aria-label="Viewing type">
                <button type="button" [class.is-on]="viewingType() === 'home'" (click)="viewingType.set('home')"><i class="pi pi-home"></i>Home</button>
                <button type="button" [class.is-on]="viewingType() === 'cinema'" (click)="viewingType.set('cinema')"><i class="pi pi-ticket"></i>Cinema</button>
              </div>
            </div>
          </div>

          <fieldset class="pl-fieldset">
            <legend><label class="pl-toggle"><input type="checkbox" [ngModel]="isNew()" (ngModelChange)="isNew.set($event)" /><span>New release</span></label></legend>
            @if (isNew()) {
              <div class="pl-form-grid">
                <label class="pl-field"><span>Release type</span>
                  <select class="pl-select" [ngModel]="releaseKind()" (ngModelChange)="releaseKind.set($event); manual.set(true)">
                    <option ngValue="theatrical">In cinemas</option>
                    <option ngValue="physical">On Blu-ray / DVD</option>
                  </select>
                </label>
                <label class="pl-field"><span>UK release date</span>
                  <input type="date" class="pl-input" [ngModel]="releaseDate()" (ngModelChange)="releaseDate.set($event); manual.set(true)" />
                </label>
                <label class="pl-field"><span>Date status</span>
                  <select class="pl-select" [ngModel]="releaseStatus()" (ngModelChange)="releaseStatus.set($event); manual.set(true)">
                    <option ngValue="confirmed">Confirmed</option>
                    <option ngValue="provisional">Provisional</option>
                    <option ngValue="unknown">Unknown</option>
                  </select>
                </label>
                <div class="pl-field"><span>&nbsp;</span>
                  <button type="button" class="pl-btn pl-btn--small" (click)="refreshRelease()" [disabled]="!e.tmdbId || refreshing()">
                    <i class="pi pi-refresh" [class.pi-spin]="refreshing()"></i>Use TMDb’s date
                  </button>
                </div>
              </div>
              <p class="pl-muted pl-small">
                @if (manual()) { You’ve set this release date yourself, so it won’t be updated automatically. }
                @else { Updated automatically from TMDb’s UK listing. A cinema date is never used as the Blu-ray date. }
              </p>
            }
          </fieldset>

          <label class="pl-field"><span>Notes</span>
            <textarea class="pl-input" rows="2" [ngModel]="notes()" (ngModelChange)="notes.set($event)"></textarea>
          </label>
        </div>

        <footer class="pl-modal__foot">
          <button type="button" class="pl-btn pl-btn--ghost pl-btn--danger" (click)="remove()"><i class="pi pi-trash"></i>Remove from plan</button>
          <span class="pl-spacer"></span>
          <button type="button" class="pl-btn pl-btn--ghost" (click)="close()">Cancel</button>
          <button type="button" class="pl-btn pl-btn--primary" (click)="save()" [disabled]="busy()">@if (busy()) { <i class="pi pi-spin pi-spinner"></i> }Save</button>
        </footer>
      </div>
    }
  `,
})
export class PlanEntryDialogComponent {
  public readonly store = inject(PlanStore);
  public readonly ui = inject(PlanUi);
  private readonly diary = inject(DiaryStore);
  public readonly months = MONTHS;

  public readonly entry = computed(() => this.store.entries().find(e => e.id === this.ui.entryOpen()) ?? null);
  private readonly start = untracked(() => this.entry());

  public readonly status = signal(this.start?.status ?? 'planned');
  public readonly watchedDate = signal(this.start?.watchedDate ?? todayIso());
  public readonly logDiary = signal(false);
  public readonly month = signal<number | null>(this.start?.month ?? null);
  public readonly viewDate = signal(this.start?.viewDate ?? '');
  public readonly groupId = signal<number | null>(this.start?.groupId ?? null);
  public readonly viewingType = signal(this.start?.viewingType ?? 'home');
  public readonly isNew = signal(this.start?.isNewRelease ?? false);
  public readonly releaseKind = signal<ReleaseKind>(this.start?.releaseKind ?? 'theatrical');
  public readonly releaseDate = signal(this.start?.releaseDate ?? '');
  public readonly releaseStatus = signal<ReleaseStatus>(this.start?.releaseStatus ?? 'unknown');
  public readonly manual = signal(this.start?.releaseManual ?? false);
  public readonly notes = signal(this.start?.notes ?? '');
  public readonly busy = signal(false);
  public readonly refreshing = signal(false);

  constructor() {
    void this.diary.ensureLoaded();
    effect(() => { if (this.ui.entryOpen() != null && !this.entry() && this.store.loaded()) untracked(() => this.close()); });
  }

  public readonly poster = computed(() => posterUrl(this.entry()?.posterPath, 'w92'));
  public readonly groupName = computed(() => {
    const id = this.entry()?.groupId;
    return id != null ? this.store.groupById().get(id)?.name ?? null : null;
  });

  public readonly diaryNote = computed(() => {
    const e = this.entry();
    if (!e) return '';
    const films = this.diary.films();
    if (e.diaryId) {
      const f = films.find(x => x.id === e.diaryId);
      return f ? `Logged in your Film Diary on ${formatDate(f.watchedDate, { year: true })}.` : 'Linked to your Film Diary.';
    }
    if (e.tmdbId == null) return '';
    const past = films.filter(f => f.tmdbId === e.tmdbId);
    if (!past.length) return '';
    const last = past.reduce((a, b) => (a.watchedDate > b.watchedDate ? a : b));
    return `You’ve logged this film ${past.length}× before (last ${formatDate(last.watchedDate, { year: true })}). That doesn’t complete this viewing.`;
  });

  public monthLabel(m: number | null) { return m ? MONTHS[m - 1] : 'No month'; }

  public close() { this.ui.entryOpen.set(null); }

  public setWatched() {
    this.status.set('watched');
    if (!this.watchedDate()) this.watchedDate.set(todayIso());
  }

  public setMonth(m: number | null) {
    this.month.set(m);
    if (this.viewDate() && (m == null || parseIso(this.viewDate()).m !== m)) this.viewDate.set('');
  }

  public setDate(d: string) {
    this.viewDate.set(d || '');
    if (d) this.month.set(parseIso(d).m);
  }

  public async refreshRelease() {
    const e = this.entry();
    if (!e?.tmdbId) return;
    this.refreshing.set(true);
    const info = (await this.store.fetchReleaseInfo([e.tmdbId], true)).get(e.tmdbId);
    this.refreshing.set(false);
    if (!info) { this.store.toast('TMDb couldn’t be reached just now.', false, true); return; }
    const r = info[this.releaseKind()];
    this.releaseDate.set(r.date ?? '');
    this.releaseStatus.set(r.status);
    this.manual.set(false);
  }

  public async save() {
    const e = this.entry();
    if (!e) return;
    this.busy.set(true);
    const patch: Partial<PlanEntry> = {
      status: this.status(), watchedDate: this.status() === 'watched' ? (this.watchedDate() || todayIso()) : null,
      month: this.month(), viewDate: this.viewDate() || null, groupId: this.groupId(), viewingType: this.viewingType(),
      isNewRelease: this.isNew(), notes: this.notes().trim() || null,
      releaseKind: this.isNew() ? this.releaseKind() : e.releaseKind, releaseDate: this.isNew() ? (this.releaseDate() || null) : e.releaseDate,
      releaseStatus: this.isNew() ? (this.releaseDate() ? this.releaseStatus() : 'unknown') : e.releaseStatus,
      releaseManual: this.isNew() ? this.manual() : e.releaseManual,
    };
    if (patch.groupId !== e.groupId && patch.groupId != null) patch.sortOrder = this.store.endOfGroup(patch.groupId);
    if (patch.groupId == null && e.groupId != null) patch.sortOrder = this.store.endOfMonth(patch.month ?? null);
    if (patch.status === 'watched' && this.logDiary() && !e.diaryId) {
      const priorLogs = this.diary.films().filter(f => e.tmdbId != null && f.tmdbId === e.tmdbId).length;
      const logged = await this.diary.add({
        watchedDate: patch.watchedDate as string, name: e.title, year: e.releaseYear, director: null, rating: null,
        rewatch: priorLogs > 0, tags: [], flags: [], foreignLanguage: null, notes: null, tmdbId: e.tmdbId, posterPath: e.posterPath, runtime: null,
      });
      if (logged) patch.diaryId = logged.id;
      else this.store.toast('The Film Diary entry could not be saved, but the plan was updated.', false, true);
    }
    await this.store.updateEntry(e.id, patch, `Updated ${e.title}`);
    this.busy.set(false);
    this.close();
  }

  public remove() {
    const e = this.entry();
    if (!e) return;
    this.close();
    void this.store.removeEntries([e.id], `Removed ${e.title} from the planner`);
  }
}

// ─────────────────────────────────────────────────────────────
// Create / edit a plan
// ─────────────────────────────────────────────────────────────
@Component({
  selector: 'pl-group-dialog',
  standalone: true,
  imports: [FormsModule],
  template: `
    <div class="pl-modal-backdrop" (click)="close()"></div>
    <div class="pl-modal pl-modal--wide" role="dialog" aria-modal="true" aria-labelledby="pl-group-title">
      <header class="pl-modal__head">
        <h2 id="pl-group-title">{{ existing() ? 'Edit plan' : 'Create a plan' }}</h2>
        <button type="button" class="pl-icon-btn" (click)="close()" aria-label="Close"><i class="pi pi-times"></i></button>
      </header>
      <div class="pl-modal__body">
        <div class="pl-form-grid">
          <label class="pl-field pl-field--wide"><span>Name</span>
            <input class="pl-input" [ngModel]="name()" (ngModelChange)="name.set($event)" placeholder="e.g. The Road to Shrek 5" autofocus />
          </label>
          <label class="pl-field"><span>Type <em>(optional label)</em></span>
            <select class="pl-select" [ngModel]="planType()" (ngModelChange)="planType.set($event)">
              <option [ngValue]="null">No label</option>
              @for (t of types; track t.key) { <option [ngValue]="t.key">{{ t.label }}</option> }
            </select>
          </label>
          <label class="pl-field"><span>Month</span>
            <select class="pl-select" [ngModel]="homeMonth()" (ngModelChange)="homeMonth.set($event)">
              <option [ngValue]="null">No month yet</option>
              @for (m of months; track $index) { <option [ngValue]="$index + 1">{{ m }} {{ store.year() }}</option> }
            </select>
          </label>
          @if (existing() && homeMonth() !== existing()!.homeMonth && filmCount()) {
            <label class="pl-toggle pl-field--wide"><input type="checkbox" [ngModel]="moveFilms()" (ngModelChange)="moveFilms.set($event)" /><span>Move its {{ filmCount() }} films to {{ homeMonth() ? months[homeMonth()! - 1] : 'no month' }} too</span></label>
          }
          <label class="pl-field"><span>From <em>(optional)</em></span><input type="date" class="pl-input" [ngModel]="startDate()" (ngModelChange)="startDate.set($event)" /></label>
          <label class="pl-field"><span>To <em>(optional)</em></span><input type="date" class="pl-input" [ngModel]="endDate()" (ngModelChange)="endDate.set($event)" /></label>
          <label class="pl-field pl-field--wide"><span>Description <em>(optional)</em></span>
            <textarea class="pl-input" rows="2" [ngModel]="description()" (ngModelChange)="description.set($event)"></textarea>
          </label>
        </div>

        <fieldset class="pl-fieldset">
          <legend>Linked upcoming release <em class="pl-muted">(optional)</em></legend>
          @if (relTitle()) {
            <div class="pl-linked">
              <span class="pl-linked__poster">@if (posterOf(relPoster()); as src) { <img [src]="src" alt="" /> } @else { <i class="pi pi-ticket"></i> }</span>
              <div class="pl-linked__body">
                <strong>{{ relTitle() }}</strong>
                <div class="pl-form-grid">
                  <label class="pl-field"><span>Release type</span>
                    <select class="pl-select" [ngModel]="relKind()" (ngModelChange)="setKind($event)">
                      <option ngValue="theatrical">In cinemas</option>
                      <option ngValue="physical">On Blu-ray / DVD</option>
                    </select>
                  </label>
                  <label class="pl-field"><span>UK date</span><input type="date" class="pl-input" [ngModel]="relDate()" (ngModelChange)="relDate.set($event); relManual.set(true)" /></label>
                  <label class="pl-field"><span>Date status</span>
                    <select class="pl-select" [ngModel]="relStatus()" (ngModelChange)="relStatus.set($event); relManual.set(true)">
                      <option ngValue="confirmed">Confirmed</option><option ngValue="provisional">Provisional</option><option ngValue="unknown">Unknown</option>
                    </select>
                  </label>
                </div>
                <p class="pl-muted pl-small">
                  @if (relManual()) { Entered by you — it won’t be changed automatically. }
                  @else if (relTmdbId()) { From TMDb’s UK listing. If it changes, the plan is flagged and you choose whether to reschedule. }
                </p>
                @if (!existing() || !filmInPlan()) {
                  @if (relTmdbId() && !filmInPlan()) {
                    <label class="pl-toggle"><input type="checkbox" [ngModel]="addReleaseFilm()" (ngModelChange)="addReleaseFilm.set($event)" /><span>Add {{ relTitle() }} as the last film in this plan</span></label>
                  }
                }
                <button type="button" class="pl-link-btn" (click)="unlink()">Remove link</button>
              </div>
            </div>
          } @else {
            <div class="pl-add__search">
              <i class="pi pi-search"></i>
              <input type="search" [ngModel]="relQuery()" (ngModelChange)="searchRelease($event)" placeholder="Search TMDb, e.g. Shrek 5" aria-label="Search for a release" />
              @if (relSearching()) { <i class="pi pi-spin pi-spinner"></i> }
            </div>
            <div class="pl-rel-results">
              @for (m of relMatches(); track m.tmdbId) {
                <button type="button" class="pl-rel-result" (click)="pickRelease(m)">
                  @if (posterOf(m.posterPath); as src) { <img [src]="src" alt="" /> }
                  <span>{{ m.title }} <span class="pl-row__year">{{ m.year || 'TBA' }}</span></span>
                </button>
              }
            </div>
            @if (relQuery().trim().length >= 2) {
              <button type="button" class="pl-link-btn" (click)="manualRelease()">Not on TMDb? Enter “{{ relQuery() }}” by hand</button>
            }
          }
        </fieldset>

        @if (artChoices().length) {
          <fieldset class="pl-fieldset">
            <legend>Artwork</legend>
            <div class="pl-art-choices">
              <button type="button" class="pl-art-choice" [class.is-on]="!artwork()" (click)="artwork.set(null)" title="First film’s poster"><i class="pi pi-images"></i><span>Auto</span></button>
              @for (p of artChoices(); track p) {
                <button type="button" class="pl-art-choice" [class.is-on]="artwork() === p" (click)="artwork.set(p)"><img [src]="posterOf(p)" alt="" /></button>
              }
            </div>
          </fieldset>
        }
      </div>
      <footer class="pl-modal__foot">
        <button type="button" class="pl-btn pl-btn--ghost" (click)="close()">Cancel</button>
        <button type="button" class="pl-btn pl-btn--primary" (click)="save()" [disabled]="!name().trim() || busy()">@if (busy()) { <i class="pi pi-spin pi-spinner"></i> }{{ existing() ? 'Save plan' : 'Create plan' }}</button>
      </footer>
    </div>
  `,
})
export class PlanGroupDialogComponent {
  public readonly store = inject(PlanStore);
  public readonly ui = inject(PlanUi);
  private readonly posters = inject(PosterService);
  public readonly months = MONTHS;
  public readonly types = PLAN_TYPES;

  private readonly req = this.ui.groupEdit();
  public readonly existing = signal<PlanGroup | null>(this.req?.id != null ? this.store.groups().find(g => g.id === this.req!.id) ?? null : null);
  private readonly base = { ...emptyGroupDraft(this.store.year()), homeMonth: this.ui.defaultMonth(), ...(this.existing() ?? {}), ...(this.req?.preset ?? {}) };

  public readonly name = signal(this.base.name ?? '');
  public readonly planType = signal<string | null>(this.base.planType ?? null);
  public readonly homeMonth = signal<number | null>(this.base.homeMonth ?? null);
  public readonly moveFilms = signal(true);
  public readonly startDate = signal(this.base.startDate ?? '');
  public readonly endDate = signal(this.base.endDate ?? '');
  public readonly description = signal(this.base.description ?? '');
  public readonly relTmdbId = signal<number | null>(this.base.releaseTmdbId ?? null);
  public readonly relTitle = signal(this.base.releaseTitle ?? '');
  public readonly relKind = signal<ReleaseKind>(this.base.releaseKind ?? 'theatrical');
  public readonly relDate = signal(this.base.releaseDate ?? '');
  public readonly relStatus = signal<ReleaseStatus>(this.base.releaseStatus ?? 'unknown');
  public readonly relManual = signal(this.base.releaseManual ?? false);
  public readonly relPoster = signal<string | null>(null);
  public readonly artwork = signal<string | null>(this.base.artworkPath ?? null);
  public readonly addReleaseFilm = signal(true);
  public readonly relQuery = signal('');
  public readonly relMatches = signal<MovieMatch[]>([]);
  public readonly relSearching = signal(false);
  public readonly busy = signal(false);
  private relInfo: ReleaseInfo | null = null;
  private timer: ReturnType<typeof setTimeout> | null = null;

  public readonly films = computed(() => (this.existing() ? this.store.entriesOfGroup(this.existing()!.id) : []));
  public readonly filmCount = computed(() => this.films().length);
  public readonly filmInPlan = computed(() => this.relTmdbId() != null && this.films().some(f => f.tmdbId === this.relTmdbId()));
  public readonly artChoices = computed(() => {
    const set = new Set<string>();
    if (this.relPoster()) set.add(this.relPoster() as string);
    if (this.artwork()) set.add(this.artwork() as string);
    for (const f of this.films()) if (f.posterPath) set.add(f.posterPath);
    return [...set].slice(0, 14);
  });

  constructor() {
    const id = this.relTmdbId();
    if (id) void this.store.fetchReleaseInfo([id]).then(m => { this.relInfo = m.get(id) ?? null; this.relPoster.set(this.relInfo?.posterPath ?? null); });
  }

  public posterOf(p: string | null) { return posterUrl(p, 'w92'); }
  public close() { this.ui.groupEdit.set(null); }

  public searchRelease(q: string) {
    this.relQuery.set(q);
    if (this.timer) clearTimeout(this.timer);
    if (q.trim().length < 2) { this.relMatches.set([]); return; }
    this.timer = setTimeout(async () => {
      this.relSearching.set(true);
      const m = await this.posters.searchMovies(q.trim());
      this.relSearching.set(false);
      if (this.relQuery() === q) this.relMatches.set(m.slice(0, 8));
    }, 350);
  }

  public async pickRelease(m: MovieMatch) {
    this.relTmdbId.set(m.tmdbId);
    this.relTitle.set(m.title);
    this.relPoster.set(m.posterPath);
    this.relManual.set(false);
    const info = (await this.store.fetchReleaseInfo([m.tmdbId])).get(m.tmdbId) ?? null;
    this.relInfo = info;
    this.applyKind(this.relKind());
    if (!this.name().trim()) this.name.set(`The Road to ${m.title}`);
    if (!this.planType()) this.planType.set('release');
  }

  public manualRelease() {
    this.relTmdbId.set(null);
    this.relTitle.set(this.relQuery().trim());
    this.relManual.set(true);
    this.relStatus.set('unknown');
    this.relDate.set('');
  }

  public setKind(k: ReleaseKind) {
    this.relKind.set(k);
    if (!this.relManual()) this.applyKind(k);
  }

  private applyKind(k: ReleaseKind) {
    const r = this.relInfo?.[k];
    this.relDate.set(r?.date ?? '');
    this.relStatus.set(r?.status ?? 'unknown');
  }

  public unlink() {
    this.relTmdbId.set(null);
    this.relTitle.set('');
    this.relDate.set('');
    this.relStatus.set('unknown');
    this.relManual.set(false);
    this.relPoster.set(null);
    this.relInfo = null;
  }

  public async save() {
    const name = this.name().trim();
    if (!name) return;
    this.busy.set(true);
    const patch: Partial<PlanGroup> = {
      name, planType: this.planType(), description: this.description().trim() || null,
      startDate: this.startDate() || null, endDate: this.endDate() || null,
      releaseTmdbId: this.relTitle() ? this.relTmdbId() : null, releaseTitle: this.relTitle() || null,
      releaseKind: this.relTitle() ? this.relKind() : null, releaseDate: this.relTitle() ? (this.relDate() || null) : null,
      releaseStatus: this.relTitle() ? (this.relDate() ? this.relStatus() : 'unknown') : null,
      releaseManual: this.relTitle() ? this.relManual() : false, artworkPath: this.artwork(),
    };
    let group = this.existing();
    if (group) {
      const monthChanged = this.homeMonth() !== group.homeMonth;
      if (monthChanged && this.moveFilms() && this.filmCount()) {
        await this.store.moveGroupToMonth(group.id, this.homeMonth(), true);
      } else if (monthChanged) {
        patch.homeMonth = this.homeMonth();
        patch.sortOrder = this.store.endOfMonth(this.homeMonth());
      }
      await this.store.updateGroup(group.id, patch, `Updated “${name}”`);
      this.store.clearReleaseChange(group.id);
    } else {
      group = await this.store.createGroup({
        ...emptyGroupDraft(this.store.year()), ...patch, homeMonth: this.homeMonth(), sortOrder: this.store.endOfMonth(this.homeMonth()),
      } as ReturnType<typeof emptyGroupDraft>, `Created “${name}”`);
    }
    if (group && this.relTmdbId() && this.addReleaseFilm() && !this.filmInPlan()) {
      const info = this.relInfo;
      const kind = this.relKind();
      await this.store.addEntries([{
        ...emptyEntryDraft(this.store.year()), month: this.homeMonth(), groupId: group.id, sortOrder: this.store.endOfGroup(group.id),
        tmdbId: this.relTmdbId(), title: this.relTitle(), releaseYear: info?.year ? Number(info.year) : null, posterPath: this.relPoster(),
        viewingType: kind === 'theatrical' ? 'cinema' : 'home', isNewRelease: true, releaseKind: kind,
        releaseDate: this.relDate() || null, releaseStatus: this.relDate() ? this.relStatus() : 'unknown', releaseManual: this.relManual(),
      }], null);
    }
    this.busy.set(false);
    if (group) this.close();
  }
}

// ─────────────────────────────────────────────────────────────
// Move to…
// ─────────────────────────────────────────────────────────────
@Component({
  selector: 'pl-move-dialog',
  standalone: true,
  imports: [FormsModule],
  template: `
    <div class="pl-modal-backdrop" (click)="close()"></div>
    <div class="pl-modal" role="dialog" aria-modal="true" aria-labelledby="pl-move-title">
      <header class="pl-modal__head">
        <h2 id="pl-move-title">Move {{ what() }}</h2>
        <button type="button" class="pl-icon-btn" (click)="close()" aria-label="Close"><i class="pi pi-times"></i></button>
      </header>
      <div class="pl-modal__body">
        @if (target()?.kind === 'entries') {
          <label class="pl-field"><span>Year</span>
            <select class="pl-select" [ngModel]="year()" (ngModelChange)="year.set(+$event)">
              @for (y of years(); track y) { <option [ngValue]="y">{{ y }}</option> }
            </select>
          </label>
        }
        <div class="pl-field"><span>Month</span>
          <div class="pl-month-pick">
            @for (m of months; track $index) {
              <button type="button" [class.is-on]="month() === $index + 1" (click)="month.set($index + 1)">{{ m.slice(0, 3) }}</button>
            }
            <button type="button" class="pl-month-pick__none" [class.is-on]="month() === null" (click)="month.set(null)">No month</button>
          </div>
        </div>
        @if (target()?.kind === 'entries' && year() === store.year()) {
          <label class="pl-field"><span>Plan</span>
            <select class="pl-select" [ngModel]="groupChoice()" (ngModelChange)="groupChoice.set($event)">
              <option [ngValue]="'keep'">Keep current plan</option>
              <option [ngValue]="'none'">None (standalone)</option>
              @for (g of store.groups(); track g.id) { <option [ngValue]="String(g.id)">{{ g.name }}</option> }
            </select>
          </label>
        }
        @if (target()?.kind === 'entries' && year() !== store.year()) {
          <p class="pl-muted pl-small">Moving to another year takes films out of their plan and clears their dates.</p>
        }
        @if (spans()) {
          <div class="pl-field"><span>Which films</span>
            <label class="pl-toggle"><input type="radio" name="scope" [checked]="allFilms()" (change)="allFilms.set(true)" /><span>The whole plan</span></label>
            <label class="pl-toggle"><input type="radio" name="scope" [checked]="!allFilms()" (change)="allFilms.set(false)" /><span>Only the films in {{ fromLabel() }}</span></label>
          </div>
        }
        <p class="pl-muted pl-small">Viewing dates that don’t fall in the new month are cleared.</p>
      </div>
      <footer class="pl-modal__foot">
        <button type="button" class="pl-btn pl-btn--ghost" (click)="close()">Cancel</button>
        <button type="button" class="pl-btn pl-btn--primary" (click)="apply()">Move</button>
      </footer>
    </div>
  `,
})
export class PlanMoveDialogComponent {
  public readonly store = inject(PlanStore);
  public readonly ui = inject(PlanUi);
  public readonly months = MONTHS;
  public readonly String = String;
  public readonly target = this.ui.moveOpen;
  public readonly year = signal(this.store.year());
  public readonly years = computed(() => yearOptions(this.store.year(), this.store.knownYears()));
  private readonly first = untracked(() => {
    const t = this.target();
    if (t?.kind === 'group') return t.fromMonth;
    return this.store.entries().find(e => t?.ids.includes(e.id))?.month ?? null;
  });
  public readonly month = signal<number | null>(this.first);
  public readonly groupChoice = signal('keep');
  public readonly allFilms = signal(true);

  public readonly what = computed(() => {
    const t = this.target();
    if (!t) return '';
    if (t.kind === 'group') return `“${this.store.groupById().get(t.id)?.name ?? 'plan'}”`;
    if (t.ids.length === 1) return this.store.entries().find(e => e.id === t.ids[0])?.title ?? '1 film';
    return `${t.ids.length} films`;
  });

  public readonly spans = computed(() => {
    const t = this.target();
    if (t?.kind !== 'group') return false;
    return new Set(this.store.entriesOfGroup(t.id).map(e => e.month)).size > 1;
  });

  public fromLabel() {
    const t = this.target();
    return t?.kind === 'group' && t.fromMonth ? MONTHS[t.fromMonth - 1] : 'no month';
  }

  public close() { this.ui.moveOpen.set(null); }

  public async apply() {
    const t = this.target();
    if (!t) return;
    this.close();
    if (t.kind === 'group') {
      await this.store.moveGroupToMonth(t.id, this.month(), this.allFilms() || !this.spans(), t.fromMonth);
      return;
    }
    if (this.year() !== this.store.year()) {
      await this.store.moveEntriesToMonth(t.ids, this.month(), this.year());
    } else {
      const choice = this.groupChoice();
      const changes = this.store.entries().filter(e => t.ids.includes(e.id)).map(e => {
        const patch: Partial<PlanEntry> = this.store.monthPatch(e, this.month());
        if (choice === 'none') { patch.groupId = null; patch.sortOrder = this.store.endOfMonth(this.month()); }
        else if (choice !== 'keep') { patch.groupId = Number(choice); patch.sortOrder = this.store.endOfGroup(Number(choice)) + e.sortOrder / 1e6; }
        else if (e.groupId == null && e.month !== this.month()) patch.sortOrder = this.store.endOfMonth(this.month());
        return { id: e.id, patch };
      });
      await this.store.apply(`Moved ${changes.length === 1 ? 'a film' : changes.length + ' films'}`, changes);
    }
    this.ui.endSelection();
  }
}

// ─────────────────────────────────────────────────────────────
// Auto-schedule / bulk dates
// ─────────────────────────────────────────────────────────────
type Strategy = 'release-month' | 'month-before' | 'days-before' | 'custom';

@Component({
  selector: 'pl-schedule-dialog',
  standalone: true,
  imports: [FormsModule],
  template: `
    <div class="pl-modal-backdrop" (click)="close()"></div>
    <div class="pl-modal pl-modal--wide" role="dialog" aria-modal="true" aria-labelledby="pl-sched-title">
      <header class="pl-modal__head">
        <h2 id="pl-sched-title">{{ group() ? 'Schedule “' + group()!.name + '”' : 'Assign viewing dates' }}</h2>
        <button type="button" class="pl-icon-btn" (click)="close()" aria-label="Close"><i class="pi pi-times"></i></button>
      </header>
      <div class="pl-modal__body">
        @if (group()) {
          @if (releaseDate(); as rd) {
            <p class="pl-muted">{{ group()!.releaseTitle }} — {{ kindLabel() }} {{ fmt(rd) }} ({{ statusLabel() }})
              @if (pendingChange()) { <strong> · new date from TMDb</strong> }</p>
          } @else if (group()!.releaseTitle) {
            <p class="pl-muted">{{ group()!.releaseTitle }}’s release date is unknown, so the plan can only be scheduled provisionally with your own dates.</p>
          }
          <div class="pl-field"><span>How to schedule</span>
            <div class="pl-radio-list">
              <label class="pl-toggle" [class.is-disabled]="!releaseDate()"><input type="radio" name="st" [checked]="strategy() === 'release-month'" [disabled]="!releaseDate()" (change)="setStrategy('release-month')" /><span>Watch them during the release month</span></label>
              <label class="pl-toggle" [class.is-disabled]="!releaseDate()"><input type="radio" name="st" [checked]="strategy() === 'month-before'" [disabled]="!releaseDate()" (change)="setStrategy('month-before')" /><span>Watch them the month before release</span></label>
              <label class="pl-toggle" [class.is-disabled]="!releaseDate()"><input type="radio" name="st" [checked]="strategy() === 'days-before'" [disabled]="!releaseDate()" (change)="setStrategy('days-before')" />
                <span>Finish <input type="number" min="0" max="365" class="pl-input pl-input--tiny" [ngModel]="daysBefore()" (ngModelChange)="setDaysBefore($event)" [disabled]="!releaseDate()" /> days before release</span></label>
              <label class="pl-toggle"><input type="radio" name="st" [checked]="strategy() === 'custom'" (change)="setStrategy('custom')" /><span>Between dates I choose</span></label>
            </div>
          </div>
        }
        <div class="pl-form-grid">
          <label class="pl-field"><span>From</span><input type="date" class="pl-input" [ngModel]="start()" (ngModelChange)="start.set($event); strategy.set('custom')" /></label>
          <label class="pl-field"><span>To</span><input type="date" class="pl-input" [ngModel]="end()" (ngModelChange)="end.set($event); strategy.set('custom')" /></label>
        </div>
        <div class="pl-radio-list">
          <label class="pl-toggle"><input type="checkbox" [ngModel]="keepDated()" (ngModelChange)="keepDated.set($event)" /><span>Leave films that already have a date alone</span></label>
          @if (releaseFilm()) {
            <label class="pl-toggle"><input type="checkbox" [ngModel]="releaseOnDay()" (ngModelChange)="releaseOnDay.set($event)" [disabled]="!releaseDate()" /><span>Watch {{ releaseFilm()!.title }} on release day{{ group()!.releaseKind !== 'physical' ? ' (cinema)' : '' }}</span></label>
          }
        </div>
        @if (skippedCount()) { <p class="pl-muted pl-small">{{ skippedCount() }} watched or skipped {{ skippedCount() === 1 ? 'film is' : 'films are' }} left as they are.</p> }

        <h3 class="pl-subhead">Preview</h3>
        @if (error()) { <p class="pl-error-note">{{ error() }}</p> }
        <ol class="pl-preview">
          @for (p of preview(); track p.entry.id) {
            <li [class.is-same]="p.date === p.entry.viewDate">
              <span class="pl-preview__title">{{ p.entry.title }}</span>
              <span class="pl-preview__dates">
                @if (p.entry.viewDate && p.entry.viewDate !== p.date) { <s>{{ fmt(p.entry.viewDate) }}</s> → }
                <strong>{{ p.date ? fmtDay(p.date) : 'unchanged' }}</strong>
              </span>
            </li>
          } @empty { <li class="pl-muted">Nothing to schedule.</li> }
        </ol>
      </div>
      <footer class="pl-modal__foot">
        <button type="button" class="pl-btn pl-btn--ghost" (click)="close()">Cancel</button>
        <button type="button" class="pl-btn pl-btn--primary" (click)="apply()" [disabled]="!!error() || !changes().length">Apply schedule</button>
      </footer>
    </div>
  `,
})
export class PlanScheduleDialogComponent {
  public readonly store = inject(PlanStore);
  public readonly ui = inject(PlanUi);
  private readonly req = this.ui.scheduleOpen();

  public readonly group = computed(() => (this.req?.groupId != null ? this.store.groupById().get(this.req.groupId) ?? null : null));
  public readonly pendingChange = computed(() => (this.req?.groupId != null ? this.store.releaseChanges().get(this.req.groupId) ?? null : null));
  public readonly releaseDate = computed(() => (this.pendingChange() ? this.pendingChange()!.date : this.group()?.releaseDate ?? null));

  public readonly targets = computed(() => {
    if (this.req?.groupId != null) return this.store.entriesOfGroup(this.req.groupId);
    const ids = this.req?.entryIds ?? [];
    return this.store.entries().filter(e => ids.includes(e.id)).sort((a, b) => (a.month ?? 13) - (b.month ?? 13) || a.sortOrder - b.sortOrder);
  });
  public readonly releaseFilm = computed(() => {
    const g = this.group();
    return g?.releaseTmdbId ? this.targets().find(e => e.tmdbId === g.releaseTmdbId && e.status === 'planned') ?? null : null;
  });
  public readonly skippedCount = computed(() => this.targets().filter(e => e.status !== 'planned').length);

  public readonly strategy = signal<Strategy>('custom');
  public readonly daysBefore = signal(7);
  public readonly start = signal('');
  public readonly end = signal('');
  public readonly keepDated = signal(false);
  public readonly releaseOnDay = signal(true);

  constructor() {
    if (this.releaseDate()) this.setStrategy('month-before');
    else this.defaultRange();
  }

  private defaultRange() {
    const g = this.group();
    const year = this.store.year();
    if (g?.startDate && g.endDate) { this.start.set(g.startDate); this.end.set(g.endDate); return; }
    const m = g?.homeMonth ?? this.targets().find(e => e.month)?.month ?? this.ui.defaultMonth() ?? 1;
    const today = todayIso();
    const first = isoDate(year, m, 1);
    this.start.set(first < today && parseIso(today).y === year && parseIso(today).m === m ? today : first);
    this.end.set(isoDate(year, m, daysInMonth(year, m)));
  }

  public setDaysBefore(n: number) {
    this.daysBefore.set(Math.max(0, Number(n) || 0));
    if (this.strategy() === 'days-before') this.setStrategy('days-before');
  }

  public setStrategy(s: Strategy) {
    this.strategy.set(s);
    const rd = this.releaseDate();
    if (s === 'custom' || !rd) { if (!this.start()) this.defaultRange(); return; }
    const { y, m } = parseIso(rd);
    const today = todayIso();
    const films = this.toSchedule().length;
    if (s === 'release-month') {
      const first = isoDate(y, m, 1);
      this.start.set(first < today && today < rd ? today : first);
      const end = addDays(rd, this.releaseFilm() && this.releaseOnDay() ? -1 : 0);
      this.end.set(end < this.start() ? this.start() : end);
    } else if (s === 'month-before') {
      const py = m === 1 ? y - 1 : y;
      const pm = m === 1 ? 12 : m - 1;
      this.start.set(isoDate(py, pm, 1));
      this.end.set(isoDate(py, pm, daysInMonth(py, pm)));
    } else {
      const end = addDays(rd, -this.daysBefore());
      this.end.set(end);
      this.start.set(addDays(end, -Math.max(0, (films - 1) * 2)));
    }
  }

  /** Films the spread applies to (planned ones, in viewing order; the release film is handled separately). */
  public readonly toSchedule = computed(() => this.targets().filter(e =>
    e.status === 'planned' && !(this.keepDated() && e.viewDate) && !(this.releaseFilm()?.id === e.id && this.releaseOnDay() && this.releaseDate())));

  public readonly error = computed(() => {
    if (!this.start() || !this.end()) return 'Choose a start and end date.';
    if (this.end() < this.start()) return 'The end date is before the start date.';
    return '';
  });

  public readonly preview = computed(() => {
    const rows: { entry: PlanEntry; date: string | null }[] = [];
    const list = this.toSchedule();
    const dates = this.error() ? [] : spreadDates(this.start(), this.end(), list.length);
    const byId = new Map(list.map((e, i) => [e.id, dates[i] ?? null]));
    const rf = this.releaseFilm();
    for (const e of this.targets()) {
      if (rf && e.id === rf.id && this.releaseOnDay() && this.releaseDate()) rows.push({ entry: e, date: this.releaseDate() });
      else if (byId.has(e.id)) rows.push({ entry: e, date: byId.get(e.id) ?? null });
      else rows.push({ entry: e, date: e.viewDate });
    }
    return rows;
  });

  public readonly changes = computed(() => this.preview()
    .filter(p => p.date && p.date !== p.entry.viewDate)
    .map(p => {
      const patch: Partial<PlanEntry> = { viewDate: p.date };
      const rf = this.releaseFilm();
      if (rf && p.entry.id === rf.id && this.group()?.releaseKind !== 'physical') patch.viewingType = 'cinema';
      return { id: p.entry.id, patch };
    }));

  public kindLabel() { return releaseKindLabel(this.group()?.releaseKind); }
  public statusLabel() { return releaseStatusLabel(this.pendingChange()?.status ?? this.group()?.releaseStatus).toLowerCase(); }
  public fmt(d: string) { return formatDate(d, { year: true }); }
  public fmtDay(d: string) { return formatDate(d, { weekday: true, year: true }); }
  public close() { this.ui.scheduleOpen.set(null); }

  public async apply() {
    const changes = this.changes();
    const g = this.group();
    const groupChanges = g && this.pendingChange()
      ? [{ id: g.id, patch: { releaseDate: this.pendingChange()!.date, releaseStatus: this.pendingChange()!.status } as Partial<PlanGroup> }]
      : [];
    this.close();
    const ok = await this.store.apply(`Scheduled ${changes.length} ${changes.length === 1 ? 'film' : 'films'}`, changes, groupChanges);
    if (ok && g) this.store.clearReleaseChange(g.id);
    this.ui.endSelection();
  }
}

// ─────────────────────────────────────────────────────────────
// Copy a plan to another year
// ─────────────────────────────────────────────────────────────
@Component({
  selector: 'pl-duplicate-dialog',
  standalone: true,
  imports: [FormsModule],
  template: `
    <div class="pl-modal-backdrop" (click)="close()"></div>
    <div class="pl-modal pl-modal--narrow" role="dialog" aria-modal="true" aria-labelledby="pl-dup-title">
      <header class="pl-modal__head">
        <h2 id="pl-dup-title">Copy “{{ group()?.name }}”</h2>
        <button type="button" class="pl-icon-btn" (click)="close()" aria-label="Close"><i class="pi pi-times"></i></button>
      </header>
      <div class="pl-modal__body">
        <label class="pl-field"><span>Copy to</span>
          <select class="pl-select" [ngModel]="year()" (ngModelChange)="year.set(+$event)">
            @for (y of years(); track y) { <option [ngValue]="y">{{ y }}</option> }
          </select>
        </label>
        <p class="pl-muted pl-small">The copy keeps the films, order, months and dates (moved to {{ year() }}), with every film set back to planned. The original plan isn’t changed.</p>
      </div>
      <footer class="pl-modal__foot">
        <button type="button" class="pl-btn pl-btn--ghost" (click)="close()">Cancel</button>
        <button type="button" class="pl-btn pl-btn--primary" (click)="apply()" [disabled]="busy()">@if (busy()) { <i class="pi pi-spin pi-spinner"></i> }Copy plan</button>
      </footer>
    </div>
  `,
})
export class PlanDuplicateDialogComponent {
  public readonly store = inject(PlanStore);
  public readonly ui = inject(PlanUi);
  public readonly group = computed(() => this.store.groupById().get(this.ui.duplicateOpen() ?? -1) ?? null);
  public readonly year = signal(this.store.year() + 1);
  public readonly years = computed(() => yearOptions(this.store.year() + 1, this.store.knownYears()).filter(y => y !== this.store.year()));
  public readonly busy = signal(false);
  public close() { this.ui.duplicateOpen.set(null); }
  public async apply() {
    const g = this.group();
    if (!g) return;
    this.busy.set(true);
    await this.store.duplicateGroupToYear(g.id, this.year());
    this.busy.set(false);
    this.close();
  }
}

// ─────────────────────────────────────────────────────────────
// Confirmation
// ─────────────────────────────────────────────────────────────
@Component({
  selector: 'pl-confirm-dialog',
  standalone: true,
  template: `
    @if (ui.confirm(); as c) {
      <div class="pl-modal-backdrop" (click)="ui.confirm.set(null)"></div>
      <div class="pl-modal pl-modal--narrow" role="alertdialog" aria-modal="true" aria-labelledby="pl-confirm-title">
        <header class="pl-modal__head"><h2 id="pl-confirm-title">{{ c.title }}</h2></header>
        <div class="pl-modal__body"><p>{{ c.message }}</p></div>
        <footer class="pl-modal__foot pl-modal__foot--wrap">
          <button type="button" class="pl-btn pl-btn--ghost" (click)="ui.confirm.set(null)">Cancel</button>
          @for (a of c.actions; track a.label) {
            <button type="button" class="pl-btn" [class.pl-btn--danger]="a.tone === 'danger'" [class.pl-btn--primary]="a.tone === 'primary'" (click)="ui.confirm.set(null); a.run()">{{ a.label }}</button>
          }
        </footer>
      </div>
    }
  `,
})
export class PlanConfirmDialogComponent {
  public readonly ui = inject(PlanUi);
}

// ─────────────────────────────────────────────────────────────
// Month theme
// ─────────────────────────────────────────────────────────────
@Component({
  selector: 'pl-theme-dialog',
  standalone: true,
  imports: [FormsModule],
  template: `
    <div class="pl-modal-backdrop" (click)="close()"></div>
    <div class="pl-modal" role="dialog" aria-modal="true" aria-labelledby="pl-theme-title">
      <header class="pl-modal__head">
        <h2 id="pl-theme-title">{{ monthName }} {{ store.year() }} theme</h2>
        <button type="button" class="pl-icon-btn" (click)="close()" aria-label="Close"><i class="pi pi-times"></i></button>
      </header>
      <div class="pl-modal__body">
        @if (!store.themesAvailable()) {
          <p class="pl-error-note">Themes aren’t switched on in the database yet, so this can’t be saved.</p>
        }
        <label class="pl-field"><span>Theme <em>(leave blank for none)</em></span>
          <input class="pl-input" [ngModel]="theme()" (ngModelChange)="theme.set($event)" placeholder="e.g. M. Night Shyamalan" autofocus (keyup.enter)="save()" />
        </label>
        @if (planNames().length) {
          <div class="pl-field"><span>Use a plan name</span>
            <div class="pl-theme-picks">
              @for (n of planNames(); track n) { <button type="button" class="pl-chip" (click)="theme.set(n)">{{ n }}</button> }
            </div>
          </div>
        }
        <div class="pl-field"><span>Representative poster</span>
          @if (films().length) {
            <div class="pl-art-choices">
              <button type="button" class="pl-art-choice" [class.is-on]="cover() === null" (click)="cover.set(null)" title="First film in the month"><i class="pi pi-images"></i><span>Auto</span></button>
              @for (f of films(); track f.id) {
                <button type="button" class="pl-art-choice" [class.is-on]="cover() === f.id" (click)="cover.set(f.id)" [attr.title]="f.title" [attr.aria-label]="f.title"><img [src]="poster(f.posterPath)" alt="" /></button>
              }
            </div>
          } @else {
            <p class="pl-muted pl-small">Add films to {{ monthName }} to choose a poster.</p>
          }
        </div>
      </div>
      <footer class="pl-modal__foot">
        @if (current()?.theme) { <button type="button" class="pl-btn pl-btn--ghost pl-btn--danger" (click)="clear()">Remove theme</button> }
        <span class="pl-spacer"></span>
        <button type="button" class="pl-btn pl-btn--ghost" (click)="close()">Cancel</button>
        <button type="button" class="pl-btn pl-btn--primary" (click)="save()" [disabled]="busy() || !store.themesAvailable()">Save</button>
      </footer>
    </div>
  `,
})
export class PlanThemeDialogComponent {
  public readonly store = inject(PlanStore);
  public readonly ui = inject(PlanUi);
  private readonly month = this.ui.themeEdit() ?? 1;
  public readonly monthName = MONTHS[this.month - 1];
  public readonly current = computed(() => this.store.monthInfo(this.month));
  public readonly theme = signal(this.ui.themeDraft() ?? this.store.monthInfo(this.month)?.theme ?? '');
  public readonly cover = signal<number | null>(this.store.monthInfo(this.month)?.coverEntryId ?? null);
  public readonly busy = signal(false);
  public readonly films = computed(() => this.store.entries().filter(e => e.month === this.month && e.posterPath).slice(0, 24));
  public readonly planNames = computed(() => this.store.groups().filter(g => g.homeMonth === this.month).map(g => g.name));

  public poster(p: string | null) { return posterUrl(p, 'w92'); }
  public close() { this.ui.themeEdit.set(null); this.ui.themeDraft.set(null); }

  public async save() {
    this.busy.set(true);
    const ok = await this.store.setMonthTheme(this.month, this.theme(), this.cover(), `Saved ${this.monthName}’s theme`);
    this.busy.set(false);
    if (ok) this.close();
  }

  public async clear() {
    this.busy.set(true);
    const ok = await this.store.setMonthTheme(this.month, null, this.cover(), `Removed ${this.monthName}’s theme`);
    this.busy.set(false);
    if (ok) this.close();
  }
}
