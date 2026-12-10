import { Component, OnInit, inject, signal, ViewChild, ElementRef } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { Router, ActivatedRoute } from '@angular/router';
import { ConfirmationService, MenuItem } from 'primeng/api';
import { ButtonModule } from 'primeng/button';
import { ConfirmPopupModule } from 'primeng/confirmpopup';
import { MenuModule } from 'primeng/menu';
import { AuthService } from '@auth0/auth0-angular';
import { map } from 'rxjs';
import { Movie } from '../movies.data';
import { CollectionStorageService } from '../collection-storage.service';
import { ProfileService } from '../profile.service';
import { AuthRoleService } from '../auth-role.service';
import { CollectionDefinition, getCollectionDefinition, normalizeEnabledCollections } from '../collection-types';
import { TagColorService, TagColor } from '../tag-color.service';
import { DiaryEntry } from '../diary.data';
import { DiaryService } from '../diary.service';
import { SupabaseService } from '../supabase.service';
import { PosterService, PosterQuery, PosterOption } from '../poster.service';

type SortField = 'id' | 'title';
type SortDir = 'asc' | 'desc';
type TagSummary = { tag: string; count: number; color: TagColor | null };

@Component({
  selector: 'app-collection',
  standalone: true,
  imports: [CommonModule, FormsModule, ButtonModule, ConfirmPopupModule, MenuModule],
  templateUrl: './collection.html',
  styleUrl: './collection.scss'
})
export class CollectionComponent implements OnInit {
  public collections: Array<{ path: string; label: string; icon: string }> = [];

  public movies = signal<Movie[]>([]);
  public isLoaded = false;

  public activeCollectionPath = 'bluray';
  public collectionKey = '';
  public collectionTitle = '';
  public collectionIcon = '';
  public itemLabel = 'item';
  public isWishlist = false;

  public searchQuery = '';
  public sortField: SortField = 'id';
  public sortDir: SortDir = 'asc';

  public showModal = false;
  public isEditing = false;
  public modalMovie: Partial<Movie> = {};
  public modalError = '';
  public modalTags = '';
  public editingMovieId: number | null = null;
  private editingMovieRef: Movie | null = null;
  public movieMenuItems: MenuItem[] = [];

  public isReadOnly = false;
  public loadError = '';

  public hiddenIds = new Set<number>();

  // tag color picker
  public colorPickerTag: string | null = null;
  public tagColors: Record<string, TagColor> = {};
  public showTagsModal = false;

  public accountMenuOpen = false;

  // ── Blu-ray diary ─────────────────────────────────────────
  public bluraySubTab = signal<'collection' | 'diary'>('collection');
  public diaryEntries = signal<DiaryEntry[]>([]);
  public diaryLoaded = false;
  public diarySearch = '';
  public diarySortField: 'date' | 'title' | 'rating' = 'date';
  public diarySortDir: 'asc' | 'desc' = 'desc';
  public diaryRewatchFilter: boolean | null = null;
  public diaryCompanionFilter: string | null = null;
  public diaryPlatformFilter: string | null = null;

  // ── Diary add modal ────────────────────────────────────────
  public showDiaryAddModal = false;
  public diaryModalName = '';
  public diaryModalYear: number | null = null;
  public diaryModalDate = '';
  public diaryModalRating: number | null = null;
  public diaryModalRewatch = false;
  public diaryModalPlatform: string | null = null;
  public diaryModalCompanion: string | null = null;
  public diaryModalTags = '';
  public diaryModalUri = '';
  public diaryModalError = '';
  public diaryModalSaving = false;

  private readonly auth = inject(AuthService);
  private readonly authRoles = inject(AuthRoleService);
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);
  private readonly storage = inject(CollectionStorageService);
  private readonly profileService = inject(ProfileService);
  private readonly confirmationService = inject(ConfirmationService);
  private readonly tagColorService = inject(TagColorService);
  private readonly diaryService = inject(DiaryService);
  private readonly supabase = inject(SupabaseService);
  private readonly posterService = inject(PosterService);

  public readonly userDisplay$ = this.auth.user$.pipe(
    map(u => u?.email ?? u?.name ?? u?.nickname ?? 'Signed in')
  );
  public readonly primaryRole$ = this.authRoles.primaryRole$;

  public get tagColorPresets(): TagColor[] {
    return this.tagColorService.presets;
  }

  public ngOnInit() {
    const data = this.route.snapshot.data;
    const params = this.route.snapshot.params;
    this.isWishlist = !!data['isWishlist'];
    this.activeCollectionPath = data['collectionType'] ?? params['collectionType'] ?? this.route.snapshot.routeConfig?.path?.split('/').pop() ?? 'bluray';
    this.applyDefinition(getCollectionDefinition(this.activeCollectionPath), this.isWishlist);
    this.setVisibleCollections([this.activeCollectionPath]);
    void this.initialize();
  }

  private async initialize() {
    const profile = this.profileService.current() ?? await this.profileService.loadForCurrentUser();
    this.setVisibleCollections(profile?.enabled_collections);
    if (!this.isCollectionVisible(this.activeCollectionPath)) {
      void this.router.navigate(['/', this.collections[0]?.path ?? 'bluray']);
      return;
    }
    const initial = this.isWishlist ? [] : getCollectionDefinition(this.activeCollectionPath).initialItems;
    const loaded = await this.storage.loadMovies(this.collectionKey, initial);
    this.movies.set(loaded);
    this.isLoaded = true;
    this.hiddenIds = await this.storage.loadHiddenIds(this.collectionKey);
    await this.loadTagColors();
    if (this.activeCollectionPath === 'bluray') {
      void this.initDiaryData();
      void this.loadMissingPosters();
    }
  }

  private async initDiaryData() {
    const entries = await this.diaryService.loadEntries();
    this.diaryEntries.set(entries);
    this.diaryLoaded = true;
  }

  // ── Movie posters (TMDb) ────────────────────────────────────
  public posterUrl(posterPath: string | null | undefined, size: 'w92' | 'w154' = 'w92'): string | null {
    return this.posterService.posterUrl(posterPath, size);
  }

  private async loadMissingPosters(): Promise<void> {
    const missing = this.movies().filter(m => m.posterPath === undefined);
    if (missing.length === 0) return;
    const queries: PosterQuery[] = missing.map(m => ({ id: m.id, title: m.title, year: m.releaseYear || undefined }));
    const results = await this.posterService.fetchPosters(queries);
    if (results.size === 0) return;
    this.movies.update(list => list.map(m => {
      const result = results.get(m.id);
      if (!result) return m;
      return {
        ...m,
        posterPath: result.posterPath,
        tmdbId: result.tmdbId,
        // Fill in director and year only when they're blank, so anything typed by hand is kept.
        director: m.director?.trim() ? m.director : (result.director ?? m.director),
        releaseYear: m.releaseYear?.trim() ? m.releaseYear : (result.year ?? m.releaseYear),
      };
    }));
    this.save();
  }

  // ── Poster picker strip (add/edit modal) ─────────────────────
  @ViewChild('posterStrip') posterStripRef?: ElementRef<HTMLDivElement>;

  public posterCarouselOptions = signal<PosterOption[]>([]);
  public posterCarouselLoading = signal(false);

  public selectPosterOption(option: PosterOption, event?: Event): void {
    this.modalMovie.posterPath = option.filePath;
    const target = event?.currentTarget as HTMLElement | undefined;
    target?.scrollIntoView({ behavior: 'smooth', inline: 'center', block: 'nearest' });
  }

  public scrollPosterStrip(direction: number): void {
    const el = this.posterStripRef?.nativeElement;
    if (!el) return;
    el.scrollBy({ left: direction * el.clientWidth * 0.8, behavior: 'smooth' });
  }

  private scrollSelectedPosterIntoView(): void {
    const container = this.posterStripRef?.nativeElement;
    const selected = container?.querySelector<HTMLElement>('.poster-strip-item.is-selected');
    selected?.scrollIntoView({ behavior: 'auto', inline: 'center', block: 'nearest' });
  }

  private async loadPosterCarousel(): Promise<void> {
    this.posterCarouselOptions.set([]);
    const title = (this.modalMovie.title ?? '').trim();
    let tmdbId = this.modalMovie.tmdbId ?? null;
    if (!tmdbId && !title) return;

    this.posterCarouselLoading.set(true);
    if (!tmdbId) {
      const matches = await this.posterService.searchMovies(title, this.modalMovie.releaseYear || undefined);
      tmdbId = matches[0]?.tmdbId ?? null;
    }
    if (!tmdbId) { this.posterCarouselLoading.set(false); return; }

    const options = await this.posterService.fetchPosterOptions(tmdbId);
    this.posterCarouselLoading.set(false);
    this.posterCarouselOptions.set(options);
    if (options.length === 0) return;

    this.modalMovie.tmdbId = tmdbId;
    const currentPath = this.modalMovie.posterPath;
    if (!currentPath || !options.some(o => o.filePath === currentPath)) {
      this.modalMovie.posterPath = options[0].filePath;
    }
    setTimeout(() => this.scrollSelectedPosterIntoView(), 0);
  }

  public openAddDiary() {
    const now = new Date();
    const pad = (n: number) => String(n).padStart(2, '0');
    this.diaryModalName = '';
    this.diaryModalYear = null;
    this.diaryModalDate = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
    this.diaryModalRating = null;
    this.diaryModalRewatch = false;
    this.diaryModalPlatform = null;
    this.diaryModalCompanion = null;
    this.diaryModalTags = '';
    this.diaryModalUri = '';
    this.diaryModalError = '';
    this.diaryModalSaving = false;
    this.showDiaryAddModal = true;
  }

  public closeDiaryAddModal() {
    this.showDiaryAddModal = false;
  }

  public async saveDiaryEntry(): Promise<void> {
    this.diaryModalError = '';
    const name = this.diaryModalName.trim();
    if (!name) { this.diaryModalError = 'Film title is required.'; return; }
    const rawYear = this.diaryModalYear;
    const year = rawYear !== null && Number.isFinite(rawYear) ? Math.round(rawYear) : null;
    if (!year || year < 1888) { this.diaryModalError = 'Please enter a valid year.'; return; }
    if (!this.diaryModalDate) { this.diaryModalError = 'Watch date is required.'; return; }
    const extraTags = this.parseTags(this.diaryModalTags);
    const tags = this.diaryModalCompanion ? [this.diaryModalCompanion, ...extraTags] : extraTags;
    const entry: DiaryEntry = {
      name,
      year,
      watchedDate: this.diaryModalDate,
      rating: this.diaryModalRating,
      rewatch: this.diaryModalRewatch,
      platform: this.diaryModalPlatform,
      tags,
      letterboxdUri: this.diaryModalUri.trim(),
    };
    this.diaryModalSaving = true;
    const ok = await this.diaryService.addEntry(entry);
    this.diaryModalSaving = false;
    if (!ok) { this.diaryModalError = 'Failed to save entry. Please try again.'; return; }
    this.diaryEntries.update(list => [entry, ...list]);
    this.closeDiaryAddModal();
  }

  private save() {
    void this.storage.saveMovies(this.collectionKey, this.movies());
  }

  public get filtered(): Movie[] {
    let list = this.movies().filter(m => !this.hiddenIds.has(m.id));
    const q = this.searchQuery.trim().toLowerCase();
    if (q) {
      list = list.filter(m =>
        m.title.toLowerCase().includes(q) ||
        String(m.id).includes(q) ||
        (m.tags ?? []).some(tag => tag.toLowerCase().includes(q)) ||
        (this.isBluRayCollection && [
          m.director,
          m.releaseYear,
        ].some(value => value?.toLowerCase().includes(q)))
      );
    }
    return [...list].sort((a, b) => {
      const cmp = this.sortField === 'id' ? a.id - b.id : a.title.localeCompare(b.title);
      return this.sortDir === 'asc' ? cmp : -cmp;
    });
  }

  public get totalCount() { return this.movies().length; }
  public get viewTotal() {
    return this.totalCount;
  }
  public get hiddenCount() { return this.hiddenIds.size; }

  public hideMovie(id: number) {
    this.hiddenIds = new Set(this.hiddenIds).add(id);
    void this.storage.saveHiddenIds(this.collectionKey, this.hiddenIds);
  }

  public unhideAll() {
    this.hiddenIds = new Set();
    void this.storage.saveHiddenIds(this.collectionKey, this.hiddenIds);
  }
  public get isBluRayCollection() { return this.activeCollectionPath === 'bluray'; }
  public get primarySortField(): SortField { return 'id'; }
  public get primarySortLabel() { return '#'; }
  public get searchPlaceholder() {
    return 'Search by title, number, or tag...';
  }

  // ── Wishlist ──────────────────────────────────────────────
  public toggleWishlist() {
    if (this.isWishlist) {
      void this.router.navigate(['/', this.activeCollectionPath]);
    } else {
      void this.router.navigate(['/', this.activeCollectionPath + '-wishlist']);
    }
  }

  // ── Navigation ────────────────────────────────────────────

  public toggleAccountMenu() { this.accountMenuOpen = !this.accountMenuOpen; }
  public closeAccountMenu()  { this.accountMenuOpen = false; }


  public logOut() {
    this.closeAccountMenu();
    void this.auth.logout({ logoutParams: { returnTo: document.baseURI } });
  }

  public switchCollection(path: string) {
    if (!path) return;
    // Allow re-clicking the active base tab to exit wishlist mode
    if (path === this.activeCollectionPath && !this.isWishlist) return;
    void this.router.navigate(['/', path]);
  }

  // ── Sort ──────────────────────────────────────────────────
  public setSort(field: SortField) {
    if (this.sortField === field) {
      this.sortDir = this.sortDir === 'asc' ? 'desc' : 'asc';
    } else {
      this.sortField = field;
      this.sortDir = 'asc';
    }
  }

  // ── Modal ─────────────────────────────────────────────────
  public openAdd() {
    const maxId = Math.max(...this.movies().map(m => m.id), 0);
    this.modalMovie = {
      id: maxId + 1,
      title: '',
      notes: '',
      tags: [],
      director: '',
      releaseYear: '',
      platform: '',
      format: '',
    };
    this.modalError = '';
    this.modalTags = '';
    this.editingMovieId = null;
    this.editingMovieRef = null;
    this.isEditing = false;
    this.colorPickerTag = null;
    this.showModal = true;
    if (this.isBluRayCollection) void this.loadPosterCarousel();
  }

  public saveModal() {
    this.modalError = '';
    const title = this.modalMovie.title?.trim();
    if (!title) return;
    const draft = this.buildMovieDraft(title);
    const movieId = this.normalizeMovieId(this.modalMovie.id);
    if (movieId === null) {
      this.modalError = 'Number must be a positive whole number.';
      return;
    }
    if (this.isEditing) {
      const editingMovie = this.editingMovieRef;
      if (!editingMovie) return;
      this.movies.update(list => list.map(m =>
        m === editingMovie ? { ...m, ...draft, id: movieId } : m
      ));
    } else {
      this.movies.update(list => {
        const nextMovie: Movie = { id: movieId, ...draft };
        return [...list, nextMovie];
      });
    }
    this.save();
    this.modalTags = '';
    this.modalError = '';
    this.editingMovieId = null;
    this.editingMovieRef = null;
    this.colorPickerTag = null;
    this.showModal = false;
    if (this.isBluRayCollection) void this.loadMissingPosters();
  }

  public deleteMovie(movie: Movie) {
    this.movies.update(list => {
      return list.filter(m => m !== movie);
    });
    this.save();
  }

  public openEdit(movie: Movie) {
    this.modalMovie = { ...movie };
    this.modalError = '';
    this.modalTags = (movie.tags ?? []).join(', ');
    this.editingMovieId = movie.id;
    this.editingMovieRef = movie;
    this.isEditing = true;
    this.colorPickerTag = null;
    this.showModal = true;
    if (this.isBluRayCollection) void this.loadPosterCarousel();
  }

  public openMovieMenu(movie: Movie, menu: { toggle(e: Event): void }, event: Event) {
    event.stopPropagation();
    const items: MenuItem[] = [{ label: `Edit ${this.itemLabel}`, icon: 'pi pi-pencil', command: () => this.openEdit(movie) }];
    items.push(
      { separator: true },
      {
        label: `Delete ${this.itemLabel}`,
        icon: 'pi pi-trash',
        styleClass: 'danger-menu-item',
        command: (e: { originalEvent?: Event }) => this.confirmDelete(movie, e.originalEvent ?? event)
      }
    );
    this.movieMenuItems = items;
    menu.toggle(event);
  }

  public confirmDelete(movie: Movie, event: Event) {
    event.stopPropagation();
    const target = (event.currentTarget ?? event.target) as HTMLElement | null;
    const message = `Delete "${movie.title}"? This cannot be undone.`;
    if (!target) {
      if (window.confirm(message)) this.deleteMovie(movie);
      return;
    }
    this.confirmationService.confirm({
      target,
      message,
      icon: 'pi pi-exclamation-triangle',
      acceptLabel: 'Delete',
      rejectLabel: 'Cancel',
      acceptButtonStyleClass: 'p-button-danger p-button-sm',
      rejectButtonStyleClass: 'p-button-text p-button-sm',
      accept: () => this.deleteMovie(movie)
    });
  }

  public trackById(index: number, m: Movie) { return `${m.id}:${index}`; }

  // ── Tag autocomplete ───────────────────────────────────────
  public get allExistingTags(): string[] {
    const seen = new Set<string>();
    const tags: string[] = [];
    for (const movie of this.movies()) {
      for (const tag of movie.tags ?? []) {
        const lower = tag.toLowerCase();
        if (!seen.has(lower)) { seen.add(lower); tags.push(tag); }
      }
    }
    return tags.sort((a, b) => a.localeCompare(b));
  }

  public get parsedModalTags(): string[] {
    return this.parseTags(this.modalTags);
  }

  public get tagAutocompleteSuggestions(): string[] {
    const parts = this.modalTags.split(',');
    const partial = parts[parts.length - 1].trim().toLowerCase();
    if (!partial) return [];
    const current = new Set(this.parsedModalTags.map(t => t.toLowerCase()));
    return this.allExistingTags
      .filter(t => t.toLowerCase().startsWith(partial) && !current.has(t.toLowerCase()) && t.toLowerCase() !== partial)
      .slice(0, 8);
  }

  public selectTagSuggestion(tag: string) {
    const parts = this.modalTags.split(',');
    parts[parts.length - 1] = tag;
    this.modalTags = parts.join(',').replace(/^\s*,\s*/, '') + ', ';
  }

  public get createdTagSummaries(): TagSummary[] {
    const summaries = new Map<string, { tag: string; count: number }>();
    for (const movie of this.movies()) {
      for (const tag of movie.tags ?? []) {
        const trimmed = tag.trim();
        if (!trimmed) continue;
        const key = trimmed.toLowerCase();
        const existing = summaries.get(key);
        if (existing) {
          existing.count += 1;
        } else {
          summaries.set(key, { tag: trimmed, count: 1 });
        }
      }
    }
    return [...summaries.values()]
      .sort((a, b) => a.tag.localeCompare(b.tag))
      .map(summary => ({
        ...summary,
        color: this.getTagColor(summary.tag),
      }));
  }

  public openTagsModal(): void {
    this.showTagsModal = true;
  }

  public closeTagsModal(): void {
    this.showTagsModal = false;
  }

  public filterByTag(tag: string): void {
    this.searchQuery = tag;
    this.closeTagsModal();
  }

  // ── Tag colors ─────────────────────────────────────────────
  private async loadTagColors(): Promise<void> {
    const remote = await this.storage.loadTagColors(this.baseCollectionKey);
    if (Object.keys(remote).length > 0) {
      this.tagColors = remote as Record<string, TagColor>;
      this.tagColorService.setAll(this.baseCollectionKey, this.tagColors);
    } else {
      this.tagColors = this.tagColorService.getAll(this.baseCollectionKey);
    }
  }

  public getTagColor(tag: string): TagColor | null {
    return this.tagColors[tag.toLowerCase()] ?? null;
  }

  public openColorPicker(tag: string, event: Event) {
    event.stopPropagation();
    this.colorPickerTag = this.colorPickerTag === tag ? null : tag;
  }

  public setTagColor(tag: string, color: TagColor) {
    this.tagColorService.set(this.baseCollectionKey, tag, color);
    this.tagColors = this.tagColorService.getAll(this.baseCollectionKey);
    this.colorPickerTag = null;
    void this.storage.saveTagColors(this.baseCollectionKey, this.tagColors as Record<string, unknown>);
  }

  public clearTagColor(tag: string) {
    this.tagColorService.set(this.baseCollectionKey, tag, null);
    this.tagColors = this.tagColorService.getAll(this.baseCollectionKey);
    this.colorPickerTag = null;
    void this.storage.saveTagColors(this.baseCollectionKey, this.tagColors as Record<string, unknown>);
  }

  public closeColorPicker() {
    this.colorPickerTag = null;
  }


  // ── Blu-ray diary helpers ─────────────────────────────────
  public setBluraySubTab(tab: 'collection' | 'diary') {
    this.bluraySubTab.set(tab);
    this.diarySearch = '';
    this.diaryRewatchFilter = null;
    this.diaryCompanionFilter = null;
    this.diaryPlatformFilter = null;
  }

  public setDiarySort(field: 'date' | 'title' | 'rating') {
    if (this.diarySortField === field) {
      this.diarySortDir = this.diarySortDir === 'asc' ? 'desc' : 'asc';
    } else {
      this.diarySortField = field;
      this.diarySortDir = field === 'date' ? 'desc' : 'asc';
    }
  }

  public get filteredDiaryEntries(): DiaryEntry[] {
    let list = [...this.diaryEntries()];
    const q = this.diarySearch.trim().toLowerCase();
    if (q) list = list.filter(e =>
      e.name.toLowerCase().includes(q) ||
      (e.platform ?? '').toLowerCase().includes(q) ||
      e.tags.some(t => t.toLowerCase().includes(q))
    );
    if (this.diaryRewatchFilter !== null) list = list.filter(e => e.rewatch === this.diaryRewatchFilter);
    if (this.diaryCompanionFilter) {
      const cf = this.diaryCompanionFilter.toLowerCase();
      list = list.filter(e => e.tags.some(t => t.toLowerCase() === cf));
    }
    if (this.diaryPlatformFilter === 'disc') {
      list = list.filter(e => e.platform === 'Blu-ray' || e.platform === '4K Blu-ray' || e.platform === 'DVD');
    } else if (this.diaryPlatformFilter) {
      list = list.filter(e => e.platform === this.diaryPlatformFilter);
    }
    return list.sort((a, b) => {
      let cmp = 0;
      if (this.diarySortField === 'date')   cmp = a.watchedDate.localeCompare(b.watchedDate);
      else if (this.diarySortField === 'title')  cmp = a.name.localeCompare(b.name);
      else if (this.diarySortField === 'rating') cmp = (a.rating ?? 0) - (b.rating ?? 0);
      return this.diarySortDir === 'asc' ? cmp : -cmp;
    });
  }

  public get diaryTotal(): number { return this.diaryEntries().length; }

  public diaryRatingStars(rating: number | null): string {
    if (!rating) return '';
    return '★'.repeat(Math.floor(rating)) + (rating % 1 >= 0.5 ? '½' : '');
  }

  public diaryFormatDate(dateStr: string): string {
    if (!dateStr) return '';
    const [y, m, d] = dateStr.split('-').map(Number);
    return new Date(y, m - 1, d).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
  }

  // ── Private helpers ────────────────────────────────────────
  private get baseCollectionKey(): string {
    // Share tag colors between a collection and its wishlist
    return this.isWishlist
      ? this.collectionKey.replace(/-wishlist$/, '-collection')
      : this.collectionKey;
  }

  private applyDefinition(definition: CollectionDefinition, isWishlist = false) {
    this.activeCollectionPath = definition.path;
    if (isWishlist) {
      this.collectionKey = `${definition.type}-wishlist`;
      this.collectionTitle = `${definition.title} — Wishlist`;
      this.collectionIcon = 'pi-heart';
    } else {
      this.collectionKey = `${definition.type}-collection`;
      this.collectionTitle = definition.title;
      this.collectionIcon = definition.icon;
    }
    this.itemLabel = definition.itemLabel;
  }

  private setVisibleCollections(enabledCollections: unknown) {
    const enabled = normalizeEnabledCollections(enabledCollections);
    this.collections = enabled.map((type) => {
      const definition = getCollectionDefinition(type);
      return { path: definition.path, label: definition.label, icon: definition.icon };
    });
  }

  private isCollectionVisible(path: string) {
    return this.collections.some((collection) => collection.path === path);
  }

  private buildMovieDraft(title: string): Omit<Movie, 'id'> {
    return {
      title,
      notes: this.normalizeText(this.modalMovie.notes),
      director: this.normalizeText(this.modalMovie.director),
      releaseYear: this.normalizeText(this.modalMovie.releaseYear),
      tags: this.parseTags(this.modalTags),
      posterPath: this.modalMovie.posterPath,
      tmdbId: this.modalMovie.tmdbId,
    };
  }

  private normalizeText(value: unknown) {
    return typeof value === 'string' ? value.trim() : '';
  }

  private normalizeFormat(value: unknown): Movie['format'] {
    return value === 'disc' || value === 'digital' ? value : '';
  }

  private normalizeMovieId(value: unknown): number | null {
    const numeric = typeof value === 'number' ? value : Number(value);
    if (!Number.isFinite(numeric)) return null;
    if (!Number.isInteger(numeric)) return null;
    return numeric > 0 ? numeric : null;
  }

  private parseTags(value: unknown) {
    if (typeof value !== 'string') return [];
    const seen = new Set<string>();
    const tags: string[] = [];
    for (const rawTag of value.split(',')) {
      const tag = rawTag.trim();
      const key = tag.toLowerCase();
      if (!tag || seen.has(key)) continue;
      seen.add(key);
      tags.push(tag);
    }
    return tags;
  }
}
