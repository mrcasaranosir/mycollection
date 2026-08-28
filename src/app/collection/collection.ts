import { Component, OnInit, inject, signal } from '@angular/core';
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
import { CdCollectionService } from '../cd-collection.service';
import { CdAlbum, CdCompilation, CdWishlistItem, CdRsEntry, CdSubTab, RsTier, CdSortField, CdSortDir } from '../cd-types';
import { DiaryEntry } from '../diary.data';
import { DiaryService } from '../diary.service';
import { PlatLogService, PlatEntry } from '../plat-log.service';
import { SupabaseService } from '../supabase.service';
import { PosterService, PosterQuery, MovieMatch, PosterOption } from '../poster.service';

type SortField = 'id' | 'title';
type SortDir = 'asc' | 'desc';
type TagSummary = { tag: string; count: number; color: TagColor | null };

interface BucketDef { label: string; bg: string; border: string; text: string; }
const GAME_BUCKETS: BucketDef[] = [
  { label: 'Backlog',         bg: 'rgba(99,102,241,0.12)',   border: 'rgba(99,102,241,0.45)',   text: '#818cf8' },
  { label: 'PS3',             bg: 'rgba(107,114,128,0.12)',  border: 'rgba(107,114,128,0.45)',  text: '#9ca3af' },
  { label: 'Soon',            bg: 'rgba(245,158,11,0.12)',   border: 'rgba(245,158,11,0.45)',   text: '#fbbf24' },
  { label: 'Horror Survival', bg: 'rgba(220,38,38,0.12)',    border: 'rgba(220,38,38,0.45)',    text: '#f87171' },
  { label: 'To Do',           bg: 'rgba(59,130,246,0.12)',   border: 'rgba(59,130,246,0.45)',   text: '#60a5fa' },
  { label: 'Co-Op',           bg: 'rgba(139,92,246,0.12)',   border: 'rgba(139,92,246,0.45)',   text: '#a78bfa' },
  { label: 'Upcoming',        bg: 'rgba(16,185,129,0.12)',   border: 'rgba(16,185,129,0.45)',   text: '#34d399' },
  { label: 'Easy Plats',      bg: 'rgba(34,197,94,0.12)',    border: 'rgba(34,197,94,0.45)',    text: '#4ade80' },
  { label: 'Unlikely',        bg: 'rgba(148,163,184,0.12)',  border: 'rgba(148,163,184,0.45)',  text: '#cbd5e1' },
];
const GAME_COOP_PARTNERS = ['Cal', 'Nico', 'Soph', 'Drizzo', 'Fin'];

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
  public isPlatted = false;

  public searchQuery = '';
  public sortField: SortField = 'id';
  public sortDir: SortDir = 'asc';

  public showModal = false;
  public isEditing = false;
  public modalMovie: Partial<Movie> = {};
  public modalError = '';
  public modalTags = '';
  public bookModalCategories = '';
  public bookModalSourceLists = '';
  public bookModalImportFlags = '';
  public editingMovieId: number | null = null;
  private editingMovieRef: Movie | null = null;
  public movieMenuItems: MenuItem[] = [];
  public rsMenuItems: MenuItem[] = [];

  // friend view
  public isReadOnly = false;
  public friendUsername = '';
  public friendDisplayName = '';
  public loadError = '';

  public hiddenIds = new Set<number>();

  // drag-to-reorder (games only)
  public draggingIndex: number | null = null;
  public dragOverIndex: number | null = null;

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

  // ── Games plat log ─────────────────────────────────────────
  public gamesSubTab = signal<'collection' | 'platlog'>('collection');
  public platLogEntries = signal<PlatEntry[]>([]);
  public platLogLoaded = false;
  public platLogSearch = '';
  public platLogSortDir: 'asc' | 'desc' = 'desc';
  public platLogYearFilter: string | null = null;
  public platLogSourceFilter: string | null = null;
  public platLogPartnerFilter: string | null = null;

  // ── PSN sync ───────────────────────────────────────────────
  public platLogPsnNpsso = '';
  public platLogPsnSyncing = false;
  public platLogPsnConnected = false;
  public platLogPsnSyncResult: { total: number } | null = null;
  public platLogPsnError = '';

  // ── Plat log add modal ─────────────────────────────────────
  public showPlatModal = false;
  public platModalDate = '';
  public platModalTitle = '';
  public platModalSource: string = 'PS5';
  public platModalCoop = '';
  public platModalError = '';
  public platModalSaving = false;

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

  // ── Music / CD catalogue ──────────────────────────────────
  public cdSubTab = signal<CdSubTab>('albums');
  public cdAlbums = signal<CdAlbum[]>([]);
  public cdCompilations = signal<CdCompilation[]>([]);
  public cdWishlist = signal<CdWishlistItem[]>([]);
  public cdRs2012 = signal<CdRsEntry[]>([]);
  public cdRs2020 = signal<CdRsEntry[]>([]);
  public cdLoaded = false;

  // CD filter/sort state
  public cdSearch = '';
  public cdSortField: CdSortField = 'year';
  public cdSortDir: CdSortDir = 'asc';
  public cdRatingFilter: number | null = null;   // null=all, 5, 4.5, 4
  public cdTierFilter: RsTier | null = null;     // null=all
  public cdAlbumPickOnly = false;
  public cdOwnedOnly = false;                    // for RS lists

  // CD edit modal
  public showCdModal = false;
  public cdModalItem: Partial<CdAlbum & CdCompilation & CdWishlistItem> = {};
  public cdModalTags = '';
  public cdModalRating: number | null = null;

  // ── Game tracker ───────────────────────────────────────────
  public readonly gameBuckets = GAME_BUCKETS;
  public readonly gameCoopPartners = GAME_COOP_PARTNERS;
  public readonly diffLevels = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];
  public activeBrush: string | null = null;

  // Game edit modal extras
  public modalDifficulty: number | null = null;
  public modalTime: number | null = null;
  public modalDlc = false;
  public modalDlcs: Array<{ name: string; owned: boolean; difficulty: number | null; time: number | null }> = [];
  public modalCoopPartners: string[] = [];
  public modalNewDlcName = '';

  // Backup & sync
  public showBackupModal = false;
  public backupImportText = '';
  public backupImportError = '';

  private readonly auth = inject(AuthService);
  private readonly authRoles = inject(AuthRoleService);
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);
  private readonly storage = inject(CollectionStorageService);
  private readonly profileService = inject(ProfileService);
  private readonly confirmationService = inject(ConfirmationService);
  private readonly tagColorService = inject(TagColorService);
  private readonly cdService = inject(CdCollectionService);
  private readonly diaryService = inject(DiaryService);
  private readonly platLogService = inject(PlatLogService);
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
    this.isReadOnly = !!data['readOnly'];
    this.isWishlist = !!data['isWishlist'];
    this.isPlatted = !!data['isPlatted'];
    this.friendUsername = params['username'] ?? '';
    this.activeCollectionPath = data['collectionType'] ?? params['collectionType'] ?? this.route.snapshot.routeConfig?.path?.split('/').pop() ?? 'bluray';
    this.applyDefinition(getCollectionDefinition(this.activeCollectionPath), this.isWishlist, this.isPlatted);
    this.setVisibleCollections([this.activeCollectionPath]);
    void this.initialize();
  }

  private async initialize() {
    if (this.isReadOnly && this.friendUsername) {
      try {
        const profile = await this.profileService.getByUsername(this.friendUsername);
        if (profile) {
          this.friendDisplayName = profile.username;
          this.setVisibleCollections(profile.enabled_collections);
          if (!this.isCollectionVisible(this.activeCollectionPath)) {
            void this.router.navigate(['/friends', this.friendUsername, this.collections[0]?.path ?? 'bluray']);
            return;
          }
          const loaded = await this.storage.loadMoviesForUser(profile.auth0_id, this.collectionKey);
          this.movies.set(loaded);
        } else {
          this.loadError = 'Friend profile was not found.';
        }
      } catch (error) {
        console.warn('Failed to load friend collection', error);
        this.loadError = 'Friend collections are blocked until the accepted-friends read policy is added in Supabase.';
      }
      this.isLoaded = true;
      return;
    }
    const profile = this.profileService.current() ?? await this.profileService.loadForCurrentUser();
    this.setVisibleCollections(profile?.enabled_collections);
    if (!this.isCollectionVisible(this.activeCollectionPath)) {
      void this.router.navigate(['/', this.collections[0]?.path ?? 'bluray']);
      return;
    }
    const initial = this.isWishlist ? [] : getCollectionDefinition(this.activeCollectionPath).initialItems;
    const loaded = await this.storage.loadMovies(this.collectionKey, initial);
    const normalized = this.isGameCollection ? this.normalizeGameIds(loaded) : loaded;
    if (this.isGameCollection && this.gameIdsChanged(loaded, normalized)) {
      void this.storage.saveMovies(this.collectionKey, normalized);
    }
    this.movies.set(normalized);
    this.isLoaded = true;
    this.hiddenIds = await this.storage.loadHiddenIds(this.collectionKey);
    await this.loadTagColors();
    if (this.activeCollectionPath === 'music') {
      void this.initCdData();
    }
    if (this.activeCollectionPath === 'bluray') {
      void this.initDiaryData();
      void this.loadMissingPosters();
    }
    if (this.activeCollectionPath === 'games') {
      void this.initPlatLogData();
      void this.checkPsnConfig();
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
      return result ? { ...m, posterPath: result.posterPath, tmdbId: result.tmdbId } : m;
    }));
    this.save();
  }

  // ── Poster picker ────────────────────────────────────────────
  public showPosterPicker = false;
  public posterPickerStep: 'search' | 'posters' = 'search';
  public posterPickerQuery = '';
  public posterPickerYear = '';
  public posterPickerMatches: MovieMatch[] = [];
  public posterPickerOptions: PosterOption[] = [];
  public posterPickerTmdbId: number | null = null;
  public posterPickerLoading = false;
  public posterPickerError = '';

  public openPosterPicker(): void {
    this.showPosterPicker = true;
    this.posterPickerQuery = this.modalMovie.title ?? '';
    this.posterPickerYear = this.modalMovie.releaseYear ?? '';
    this.posterPickerMatches = [];
    this.posterPickerOptions = [];
    this.posterPickerError = '';
    if (this.modalMovie.tmdbId) {
      this.posterPickerTmdbId = this.modalMovie.tmdbId;
      this.posterPickerStep = 'posters';
      void this.runPosterOptionsLookup(this.modalMovie.tmdbId);
    } else {
      this.posterPickerTmdbId = null;
      this.posterPickerStep = 'search';
      void this.runPosterSearch();
    }
  }

  public closePosterPicker(): void {
    this.showPosterPicker = false;
  }

  public async runPosterSearch(): Promise<void> {
    const title = this.posterPickerQuery.trim();
    if (!title) return;
    this.posterPickerLoading = true;
    this.posterPickerError = '';
    this.posterPickerStep = 'search';
    const matches = await this.posterService.searchMovies(title, this.posterPickerYear.trim() || undefined);
    this.posterPickerLoading = false;
    this.posterPickerMatches = matches;
    if (matches.length === 0) this.posterPickerError = 'No matches found on TMDb.';
  }

  public choosePosterMatch(match: MovieMatch): void {
    this.posterPickerTmdbId = match.tmdbId;
    this.posterPickerStep = 'posters';
    void this.runPosterOptionsLookup(match.tmdbId);
  }

  public backToPosterSearch(): void {
    this.posterPickerStep = 'search';
    this.posterPickerOptions = [];
  }

  private async runPosterOptionsLookup(tmdbId: number): Promise<void> {
    this.posterPickerLoading = true;
    this.posterPickerError = '';
    const options = await this.posterService.fetchPosterOptions(tmdbId);
    this.posterPickerLoading = false;
    this.posterPickerOptions = options;
    if (options.length === 0) this.posterPickerError = 'No poster art found for this title.';
  }

  public choosePoster(option: PosterOption): void {
    if (this.posterPickerTmdbId == null) return;
    this.modalMovie.posterPath = option.filePath;
    this.modalMovie.tmdbId = this.posterPickerTmdbId;
    this.closePosterPicker();
  }

  private async initPlatLogData() {
    const entries = await this.platLogService.loadEntries();
    this.platLogEntries.set(entries);
    this.platLogLoaded = true;
  }

  public setGamesSubTab(tab: 'collection' | 'platlog') {
    this.gamesSubTab.set(tab);
    this.platLogSearch = '';
    this.platLogYearFilter = null;
    this.platLogSourceFilter = null;
    this.platLogPartnerFilter = null;
  }

  public get platLogTotal(): number { return this.platLogEntries().length; }

  public get platLogYears(): string[] {
    const years = new Set<string>();
    for (const e of this.platLogEntries()) {
      const y = e.date.slice(-4);
      if (/^\d{4}$/.test(y)) years.add(y);
    }
    return [...years].sort();
  }

  public get platLogPartners(): string[] {
    const partners = new Set<string>();
    for (const e of this.platLogEntries()) {
      if (e.coop) {
        e.coop.split(/[,&]/).map(s => s.trim()).filter(Boolean).forEach(p => partners.add(p));
      }
    }
    return [...partners].sort();
  }

  public get filteredPlatLogEntries(): PlatEntry[] {
    let list = [...this.platLogEntries()];
    const q = this.platLogSearch.trim().toLowerCase();
    if (q) list = list.filter(e => e.title.toLowerCase().includes(q) || e.coop.toLowerCase().includes(q));
    if (this.platLogYearFilter) list = list.filter(e => e.date.slice(-4) === this.platLogYearFilter);
    if (this.platLogSourceFilter) list = list.filter(e => e.source === this.platLogSourceFilter);
    if (this.platLogPartnerFilter) {
      const pf = this.platLogPartnerFilter.toLowerCase();
      list = list.filter(e => e.coop.split(/[,&]/).map(s => s.trim().toLowerCase()).includes(pf));
    }
    return list.sort((a, b) => this.platLogSortDir === 'asc' ? a.no - b.no : b.no - a.no);
  }

  private async checkPsnConfig(): Promise<void> {
    const client = await this.supabase.getClient();
    if (!client) return;
    const userId = await this.supabase.getCurrentUserId();
    if (!userId) return;
    const { data } = await client
      .from('psn_config')
      .select('user_id')
      .eq('user_id', userId)
      .maybeSingle();
    this.platLogPsnConnected = !!data;
    if (this.platLogPsnConnected) {
      void this.syncPsn();
    }
  }

  public async syncPsn(): Promise<void> {
    this.platLogPsnSyncing = true;
    this.platLogPsnError = '';
    this.platLogPsnSyncResult = null;
    try {
      const client = await this.supabase.getClient();
      if (!client) { this.platLogPsnError = 'Not connected to Supabase.'; return; }
      const npsso = this.platLogPsnNpsso.trim();
      const { data, error } = await client.functions.invoke('psn-sync', {
        body: npsso ? { npsso } : {},
      });
      if (error) { this.platLogPsnError = (error as Error).message ?? 'Sync failed.'; return; }
      if ((data as any)?.error) { this.platLogPsnError = (data as any).error; return; }
      const result = data as { total: number };
      this.platLogPsnSyncResult = result;
      this.platLogPsnConnected = true;
      this.platLogPsnNpsso = '';
      void this.initPlatLogData();
    } catch (err: unknown) {
      this.platLogPsnError = err instanceof Error ? err.message : 'Sync failed.';
    } finally {
      this.platLogPsnSyncing = false;
    }
  }

  public openAddPlat() {
    const now = new Date();
    const pad = (n: number) => String(n).padStart(2, '0');
    this.platModalDate = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
    this.platModalTitle = '';
    this.platModalSource = 'PS5';
    this.platModalCoop = '';
    this.platModalError = '';
    this.platModalSaving = false;
    this.showPlatModal = true;
  }

  public closePlatModal() { this.showPlatModal = false; }

  public async savePlatEntry(): Promise<void> {
    this.platModalError = '';
    const title = this.platModalTitle.trim();
    if (!title) { this.platModalError = 'Title is required.'; return; }
    if (!this.platModalDate) { this.platModalError = 'Date is required.'; return; }
    const [y, m, d] = this.platModalDate.split('-');
    const formattedDate = `${d}/${m}/${y}`;
    const nextNo = this.platLogEntries().length > 0 ? Math.max(...this.platLogEntries().map(e => e.no)) + 1 : 1;
    const newEntry: Omit<PlatEntry, 'id'> = {
      no: nextNo,
      date: formattedDate,
      title,
      source: this.platModalSource,
      coop: this.platModalCoop.trim(),
    };
    this.platModalSaving = true;
    const saved = await this.platLogService.addEntry(newEntry);
    this.platModalSaving = false;
    if (!saved) { this.platModalError = 'Failed to save. Please try again.'; return; }
    this.platLogEntries.update(list => [...list, saved]);
    this.closePlatModal();
  }

  public confirmDeletePlat(entry: PlatEntry, event: Event) {
    event.stopPropagation();
    const target = (event.currentTarget ?? event.target) as HTMLElement | null;
    const message = `Delete plat #${entry.no} "${entry.title}"? This cannot be undone.`;
    if (!target) {
      if (window.confirm(message)) void this.doDeletePlat(entry);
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
      accept: () => void this.doDeletePlat(entry),
    });
  }

  private async doDeletePlat(entry: PlatEntry): Promise<void> {
    if (!entry.id) return;
    const ok = await this.platLogService.deleteEntry(entry.id);
    if (ok) this.platLogEntries.update(list => list.filter(e => e.id !== entry.id));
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

  private async initCdData() {
    const [albums, compilations, wishlist, rs2012, rs2020] = await Promise.all([
      this.cdService.loadAlbums(),
      this.cdService.loadCompilations(),
      this.cdService.loadWishlist(),
      this.cdService.loadRs2012(),
      this.cdService.loadRs2020(),
    ]);
    this.cdAlbums.set(albums);
    this.cdCompilations.set(compilations);
    this.cdWishlist.set(wishlist);
    this.cdRs2012.set(rs2012);
    this.cdRs2020.set(rs2020);
    this.cdLoaded = true;
  }

  private save() {
    void this.storage.saveMovies(this.collectionKey, this.movies());
  }

  public get filtered(): Movie[] {
    let list = this.movies().filter(m => !this.hiddenIds.has(m.id));
    if (this.isPlatted) list = list.filter(m => m.platinumed);
    const q = this.searchQuery.trim().toLowerCase();
    if (q) {
      list = list.filter(m =>
        m.title.toLowerCase().includes(q) ||
        String(m.id).includes(q) ||
        (m.tags ?? []).some(tag => tag.toLowerCase().includes(q)) ||
        (this.isBluRayCollection && [
          m.director,
          m.releaseYear,
        ].some(value => value?.toLowerCase().includes(q))) ||
        (this.isBookCollection && [
          m.authorSurname,
          m.authorGivenNames,
          m.publicationYear,
          m.publicationPlace,
          m.publisher,
          m.binding,
          m.deweyClass,
          m.storageLocation,
          m.price,
          m.listNote,
          ...(m.bookCategories ?? []),
          ...(m.sourceLists ?? []),
          ...(m.importFlags ?? []),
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
    return this.isPlatted ? this.movies().filter(m => m.platinumed).length : this.totalCount;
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
  public get isGameCollection() { return this.itemLabel === 'game'; }
  public get isBookCollection() { return this.activeCollectionPath === 'books'; }
  public get isBluRayCollection() { return this.activeCollectionPath === 'bluray'; }
  public get primarySortField(): SortField { return 'id'; }
  public get primarySortLabel() { return this.isGameCollection ? 'Order' : '#'; }
  public get searchPlaceholder() {
    if (this.isBookCollection) {
      return 'Search title, author, class, category, or notes...';
    }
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

  // ── Platted ───────────────────────────────────────────────
  public togglePlatted() {
    if (this.isPlatted) {
      void this.router.navigate(['/games']);
    } else {
      void this.router.navigate(['/games-platted']);
    }
  }

  // ── Navigation ────────────────────────────────────────────
  public goToFriends() {
    void this.router.navigate(['/friends']);
  }

  public toggleAccountMenu() { this.accountMenuOpen = !this.accountMenuOpen; }
  public closeAccountMenu()  { this.accountMenuOpen = false; }

  public openSettings()      { this.closeAccountMenu(); void this.router.navigate(['/settings']); }
  public openNotifications() { this.closeAccountMenu(); void this.router.navigate(['/notifications']); }
  public openSuggestions()   { this.closeAccountMenu(); void this.router.navigate(['/suggestions']); }

  public logOut() {
    this.closeAccountMenu();
    void this.auth.logout({ logoutParams: { returnTo: document.baseURI } });
  }

  public switchCollection(path: string) {
    if (!path) return;
    // Allow re-clicking the active base tab to exit wishlist/platted mode
    if (path === this.activeCollectionPath && !this.isWishlist && !this.isPlatted) return;
    if (this.isReadOnly && this.friendUsername) {
      void this.router.navigate(['/friends', this.friendUsername, path]);
    } else {
      void this.router.navigate(['/', path]);
    }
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
      id: this.isGameCollection ? 1 : maxId + 1,
      title: '',
      notes: '',
      tags: [],
      director: '',
      releaseYear: '',
      platinumed: this.isPlatted,
      platform: '',
      format: '',
      authorSurname: '',
      authorGivenNames: '',
      publicationYear: '',
      publicationPlace: '',
      publisher: '',
      binding: '',
      deweyClass: '',
      storageLocation: '',
      price: '',
      listNote: '',
      bookCategories: [],
      sourceLists: [],
      importFlags: [],
    };
    this.modalError = '';
    this.modalTags = '';
    this.bookModalCategories = '';
    this.bookModalSourceLists = '';
    this.bookModalImportFlags = '';
    this.editingMovieId = null;
    this.editingMovieRef = null;
    this.isEditing = false;
    this.colorPickerTag = null;
    this.modalDifficulty = null;
    this.modalTime = null;
    this.modalDlc = false;
    this.modalDlcs = [];
    this.modalCoopPartners = [];
    this.modalNewDlcName = '';
    this.showPosterPicker = false;
    this.showModal = true;
  }

  public saveModal() {
    this.modalError = '';
    const title = this.modalMovie.title?.trim();
    if (!title) return;
    const draft = this.buildMovieDraft(title);
    if (this.isGameCollection) {
      this.movies.update(list => this.saveGameMovie(list, draft));
      this.sortField = 'id';
      this.sortDir = 'asc';
    } else {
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
    }
    this.save();
    this.modalTags = '';
    this.modalError = '';
    this.bookModalCategories = '';
    this.bookModalSourceLists = '';
    this.bookModalImportFlags = '';
    this.editingMovieId = null;
    this.editingMovieRef = null;
    this.colorPickerTag = null;
    this.showModal = false;
    if (this.isBluRayCollection) void this.loadMissingPosters();
  }

  public deleteMovie(movie: Movie) {
    this.movies.update(list => {
      const next = this.isGameCollection ? list.filter(m => m.id !== movie.id) : list.filter(m => m !== movie);
      return this.isGameCollection ? this.normalizeGameIds(next) : next;
    });
    this.save();
  }

  public openEdit(movie: Movie) {
    this.modalMovie = { ...movie };
    this.modalError = '';
    this.modalTags = (movie.tags ?? []).join(', ');
    this.bookModalCategories = (movie.bookCategories ?? []).join(', ');
    this.bookModalSourceLists = (movie.sourceLists ?? []).join(', ');
    this.bookModalImportFlags = (movie.importFlags ?? []).join(', ');
    this.editingMovieId = movie.id;
    this.editingMovieRef = movie;
    this.isEditing = true;
    this.colorPickerTag = null;
    this.modalDifficulty = movie.difficulty ?? null;
    this.modalTime = movie.time ?? null;
    this.modalDlc = !!movie.dlc;
    this.modalDlcs = (movie.dlcs ?? []).map(d => ({ ...d, difficulty: d.difficulty ?? null, time: d.time ?? null }));
    this.modalCoopPartners = [...(movie.coopPartners ?? [])];
    this.modalNewDlcName = '';
    this.showPosterPicker = false;
    this.showModal = true;
  }

  public openMovieMenu(movie: Movie, menu: { toggle(e: Event): void }, event: Event) {
    event.stopPropagation();
    const items: MenuItem[] = this.isGameCollection
      ? [
          { label: 'Edit game', icon: 'pi pi-pencil', command: () => this.openEdit(movie) },
          { label: 'Move to top', icon: 'pi pi-arrow-up', command: () => this.moveToTop(movie) },
          { label: 'Move to bottom', icon: 'pi pi-arrow-down', command: () => this.moveToBottom(movie) },
        ]
      : [{ label: `Edit ${this.itemLabel}`, icon: 'pi pi-pencil', command: () => this.openEdit(movie) }];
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

  public trackById(index: number, m: Movie) { return this.isGameCollection ? m.id : `${m.id}:${index}`; }

  public bookAuthor(movie: Movie): string {
    return [movie.authorSurname, movie.authorGivenNames].filter(Boolean).join(', ');
  }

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

  // ── Drag to reorder (games) ────────────────────────────────
  public moveToTop(movie: Movie) {
    const list = this.movies().filter(m => m.id !== movie.id);
    list.unshift({ ...movie });
    this.movies.set(this.normalizeGameIds(list));
    this.save();
  }

  public moveToBottom(movie: Movie) {
    const list = this.movies().filter(m => m.id !== movie.id);
    list.push({ ...movie });
    this.movies.set(this.normalizeGameIds(list));
    this.save();
  }

  public onDragStart(event: DragEvent, filteredIndex: number) {
    this.draggingIndex = filteredIndex;
    if (event.dataTransfer) event.dataTransfer.effectAllowed = 'move';
  }

  public onDragOver(event: DragEvent, filteredIndex: number) {
    event.preventDefault();
    if (event.dataTransfer) event.dataTransfer.dropEffect = 'move';
    this.dragOverIndex = filteredIndex;
  }

  public onDrop(event: DragEvent, toIndex: number) {
    event.preventDefault();
    if (this.draggingIndex === null || this.draggingIndex === toIndex) {
      this.draggingIndex = null;
      this.dragOverIndex = null;
      return;
    }
    const filtered = this.filtered;
    const fromMovie = filtered[this.draggingIndex];
    const toMovie = filtered[toIndex];
    if (!fromMovie || !toMovie) { this.draggingIndex = null; this.dragOverIndex = null; return; }
    const list = [...this.movies()];
    const fromIdx = list.findIndex(m => m.id === fromMovie.id);
    const toIdx = list.findIndex(m => m.id === toMovie.id);
    if (fromIdx === -1 || toIdx === -1) { this.draggingIndex = null; this.dragOverIndex = null; return; }
    const [item] = list.splice(fromIdx, 1);
    list.splice(toIdx, 0, item);
    this.movies.set(this.normalizeGameIds(list));
    this.save();
    this.draggingIndex = null;
    this.dragOverIndex = null;
  }

  public onDragEnd() {
    this.draggingIndex = null;
    this.dragOverIndex = null;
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

  // ── CD catalogue helpers ──────────────────────────────────
  public get isMusicCollection() { return this.activeCollectionPath === 'music'; }

  public setCdSubTab(tab: CdSubTab) {
    this.cdSubTab.set(tab);
    this.cdSearch = '';
    this.cdRatingFilter = null;
    this.cdTierFilter = null;
    this.cdAlbumPickOnly = false;
    this.cdOwnedOnly = false;
    this.cdSortField = tab === 'rs2012' || tab === 'rs2020' ? 'rs_rank' : 'year';
    this.cdSortDir = 'asc';
  }

  public setCdSort(field: CdSortField) {
    if (this.cdSortField === field) {
      this.cdSortDir = this.cdSortDir === 'asc' ? 'desc' : 'asc';
    } else {
      this.cdSortField = field;
      this.cdSortDir = field === 'allmusic_rating' ? 'desc' : 'asc';
    }
  }

  public get cdRatingLabel(): string {
    if (this.cdRatingFilter === 5)   return '5★';
    if (this.cdRatingFilter === 4.5) return '4.5★';
    if (this.cdRatingFilter === 4)   return '4★';
    return 'All ratings';
  }

  public get cdTierLabel(): string {
    if (!this.cdTierFilter) return 'All tiers';
    const map: Record<RsTier, string> = { 'top-50': 'Top 50', '51-100': '51–100', '101-250': '101–250', '251-500': '251–500' };
    return map[this.cdTierFilter];
  }

  public ratingStars(rating: number | null): string {
    if (rating === 5)   return '★★★★★';
    if (rating === 4.5) return '★★★★½';
    if (rating === 4)   return '★★★★';
    return '';
  }

  public tierLabel(tier: RsTier | null): string {
    if (!tier) return '';
    const map: Record<RsTier, string> = { 'top-50': 'RS Top 50', '51-100': 'RS 51–100', '101-250': 'RS 101–250', '251-500': 'RS 251–500' };
    return map[tier];
  }

  public get filteredCdAlbums(): CdAlbum[] {
    return this.filterAndSortCdAlbums(this.cdAlbums());
  }

  public get filteredCdCompilations(): CdCompilation[] {
    const q = this.cdSearch.trim().toLowerCase();
    let list = this.cdCompilations();
    if (q) list = list.filter(a => a.title.toLowerCase().includes(q) || a.artist.toLowerCase().includes(q));
    if (this.cdRatingFilter !== null) list = list.filter(a => a.allmusic_rating === this.cdRatingFilter);
    if (this.cdAlbumPickOnly) list = list.filter(a => a.album_pick);
    return this.sortCdList(list, this.cdSortField, this.cdSortDir) as CdCompilation[];
  }

  public get filteredCdWishlist(): CdWishlistItem[] {
    const q = this.cdSearch.trim().toLowerCase();
    let list = this.cdWishlist();
    if (q) list = list.filter(a => a.title.toLowerCase().includes(q) || a.artist.toLowerCase().includes(q));
    if (this.cdRatingFilter !== null) list = list.filter(a => a.allmusic_rating === this.cdRatingFilter);
    if (this.cdTierFilter) list = list.filter(a => a.rs_tier === this.cdTierFilter);
    if (this.cdAlbumPickOnly) list = list.filter(a => a.album_pick);
    return this.sortCdList(list, this.cdSortField, this.cdSortDir) as CdWishlistItem[];
  }

  public get filteredCdRs2012(): CdRsEntry[] {
    return this.filterCdRs(this.cdRs2012());
  }

  public get filteredCdRs2020(): CdRsEntry[] {
    return this.filterCdRs(this.cdRs2020());
  }

  private filterAndSortCdAlbums(list: CdAlbum[]): CdAlbum[] {
    const q = this.cdSearch.trim().toLowerCase();
    if (q) list = list.filter(a => a.title.toLowerCase().includes(q) || a.artist.toLowerCase().includes(q));
    if (this.cdRatingFilter !== null) list = list.filter(a => a.allmusic_rating === this.cdRatingFilter);
    if (this.cdTierFilter) list = list.filter(a => a.rs_tier === this.cdTierFilter);
    if (this.cdAlbumPickOnly) list = list.filter(a => a.album_pick);
    return this.sortCdList(list, this.cdSortField, this.cdSortDir) as CdAlbum[];
  }

  private filterCdRs(list: CdRsEntry[]): CdRsEntry[] {
    const q = this.cdSearch.trim().toLowerCase();
    if (q) list = list.filter(e => e.entry_text.toLowerCase().includes(q));
    if (this.cdOwnedOnly) list = list.filter(e => e.owned);
    return [...list].sort((a, b) => {
      const cmp = a.rs_rank - b.rs_rank;
      return this.cdSortDir === 'asc' ? cmp : -cmp;
    });
  }

  // ── CD edit modal ─────────────────────────────────────────
  public openCdEdit(item: CdAlbum | CdCompilation | CdWishlistItem) {
    this.cdModalItem = { ...(item as any) };
    this.cdModalTags = ((item as any).tags ?? []).join(', ');
    const r = (item as any).allmusic_rating as number | null;
    this.cdModalRating = r ?? null;
    this.showCdModal = true;
  }

  public closeCdModal() {
    this.showCdModal = false;
    this.cdModalItem = {};
    this.cdModalTags = '';
    this.cdModalRating = null;
  }

  public async saveCdEdit(): Promise<void> {
    const id = this.cdModalItem.id;
    if (!id) return;
    const tags = this.parseTags(this.cdModalTags);
    const rating = this.cdModalRating;
    const base = {
      year: this.cdModalItem.year ?? null,
      artist: (this.cdModalItem.artist ?? '').trim(),
      title: (this.cdModalItem.title ?? '').trim(),
      publisher: (this.cdModalItem.publisher ?? '').trim() || null,
      allmusic_rating: rating,
      is_5star: rating === 5,
      is_4half_star: rating === 4.5,
      album_pick: !!(this.cdModalItem as any).album_pick,
      notes: ((this.cdModalItem as any).notes ?? '').trim() || null,
      tags,
    };
    const tab = this.cdSubTab();
    let ok = false;
    if (tab === 'albums') {
      const updates: Partial<CdAlbum> = {
        ...base,
        rs_tier: (this.cdModalItem as CdAlbum).rs_tier ?? null,
        rs_top500: (this.cdModalItem as CdAlbum).rs_top500 ?? null,
      };
      ok = await this.cdService.updateAlbum(id, updates);
      if (ok) this.cdAlbums.update(list => list.map(a => a.id === id ? { ...a, ...updates } : a));
    } else if (tab === 'compilations') {
      const updates: Partial<CdCompilation> = base;
      ok = await this.cdService.updateCompilation(id, updates);
      if (ok) this.cdCompilations.update(list => list.map(a => a.id === id ? { ...a, ...updates } : a));
    } else if (tab === 'wishlist') {
      const updates: Partial<CdWishlistItem> = {
        ...base,
        is_4star: rating === 4,
        rs_tier: (this.cdModalItem as CdWishlistItem).rs_tier ?? null,
        rs_top500: (this.cdModalItem as CdWishlistItem).rs_top500 ?? null,
      };
      ok = await this.cdService.updateWishlistItem(id, updates);
      if (ok) this.cdWishlist.update(list => list.map(a => a.id === id ? { ...a, ...updates } : a));
    }
    if (ok) this.closeCdModal();
  }

  public openRsMenu(entry: CdRsEntry, menu: { toggle(e: Event): void }, event: Event): void {
    event.stopPropagation();
    const tab = this.cdSubTab();
    if (tab !== 'rs2012' && tab !== 'rs2020') return;
    this.rsMenuItems = [
      {
        label: entry.owned ? 'Mark as not owned' : 'Mark as owned',
        icon: entry.owned ? 'pi pi-times-circle' : 'pi pi-check-circle',
        command: () => void this.toggleRsOwned(entry, tab)
      }
    ];
    menu.toggle(event);
  }

  public async toggleRsOwned(entry: CdRsEntry, tab?: 'rs2012' | 'rs2020'): Promise<void> {
    const activeTab = tab ?? this.cdSubTab();
    if (activeTab !== 'rs2012' && activeTab !== 'rs2020') return;
    const table = activeTab === 'rs2012' ? 'cd_rs_2012' : 'cd_rs_2020';
    const newOwned = !entry.owned;
    const ok = await this.cdService.toggleRsOwned(table, entry.id, newOwned);
    if (!ok) return;
    if (activeTab === 'rs2012') {
      this.cdRs2012.update(list => list.map(e => e.id === entry.id ? { ...e, owned: newOwned } : e));
    } else {
      this.cdRs2020.update(list => list.map(e => e.id === entry.id ? { ...e, owned: newOwned } : e));
    }
  }

  private sortCdList(list: unknown[], field: CdSortField, dir: CdSortDir): unknown[] {
    return [...list].sort((a: any, b: any) => {
      let cmp = 0;
      if (field === 'year')            cmp = (a.year ?? 9999) - (b.year ?? 9999);
      else if (field === 'artist')     cmp = (a.artist ?? '').localeCompare(b.artist ?? '');
      else if (field === 'title')      cmp = a.title.localeCompare(b.title);
      else if (field === 'allmusic_rating') cmp = (a.allmusic_rating ?? 0) - (b.allmusic_rating ?? 0);
      return dir === 'asc' ? cmp : -cmp;
    });
  }

  // ── Private helpers ────────────────────────────────────────
  private get baseCollectionKey(): string {
    // Share tag colors between a collection and its wishlist
    return this.isWishlist
      ? this.collectionKey.replace(/-wishlist$/, '-collection')
      : this.collectionKey;
  }

  private applyDefinition(definition: CollectionDefinition, isWishlist = false, isPlatted = false) {
    this.activeCollectionPath = definition.path;
    if (isWishlist) {
      this.collectionKey = `${definition.type}-wishlist`;
      this.collectionTitle = `${definition.title} — Wishlist`;
      this.collectionIcon = 'pi-heart';
    } else if (isPlatted) {
      this.collectionKey = `${definition.type}-collection`;
      this.collectionTitle = `${definition.title} — Platted`;
      this.collectionIcon = 'pi-trophy';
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
    if (this.isBookCollection) {
      return {
        title,
        notes: this.normalizeText(this.modalMovie.notes),
        tags: this.parseTags(this.modalTags),
        authorSurname: this.normalizeText(this.modalMovie.authorSurname),
        authorGivenNames: this.normalizeText(this.modalMovie.authorGivenNames),
        publicationYear: this.normalizeText(this.modalMovie.publicationYear),
        publicationPlace: this.normalizeText(this.modalMovie.publicationPlace),
        publisher: this.normalizeText(this.modalMovie.publisher),
        binding: this.normalizeText(this.modalMovie.binding),
        deweyClass: this.normalizeText(this.modalMovie.deweyClass),
        storageLocation: this.normalizeText(this.modalMovie.storageLocation),
        price: this.normalizeText(this.modalMovie.price),
        listNote: this.normalizeText(this.modalMovie.listNote),
        bookCategories: this.parseSimpleList(this.bookModalCategories),
        sourceLists: this.parseSimpleList(this.bookModalSourceLists),
        importFlags: this.parseSimpleList(this.bookModalImportFlags),
      };
    }

    if (this.isGameCollection) {
      return {
        title,
        notes: this.normalizeText(this.modalMovie.notes),
        platform: this.normalizeText(this.modalMovie.platform),
        format: this.normalizeFormat(this.modalMovie.format),
        platinumed: !!this.modalMovie.platinumed,
        tags: this.parseTags(this.modalTags),
        difficulty: this.modalDifficulty,
        time: this.modalTime,
        dlc: this.modalDlc,
        dlcs: [...this.modalDlcs],
        coopPartners: [...this.modalCoopPartners],
      };
    }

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

  private parseSimpleList(value: unknown) {
    return this.parseTags(value);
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

  private saveGameMovie(list: Movie[], draft: Omit<Movie, 'id'>) {
    const targetPosition = this.normalizeGamePosition(this.modalMovie.id, list.length + (this.isEditing ? 0 : 1));

    if (this.isEditing && this.editingMovieId !== null) {
      const currentMovie = list.find(movie => movie.id === this.editingMovieId);
      if (!currentMovie) return list;
      const next = list.filter(movie => movie.id !== this.editingMovieId);
      next.splice(targetPosition - 1, 0, { ...currentMovie, ...draft, id: targetPosition });
      return this.normalizeGameIds(next);
    }

    const next = [...list];
    next.splice(targetPosition - 1, 0, { id: targetPosition, ...draft });
    return this.normalizeGameIds(next);
  }

  private normalizeGamePosition(value: unknown, maxPosition: number) {
    const numeric = typeof value === 'number' ? value : Number(value);
    if (!Number.isFinite(numeric)) return maxPosition;
    return Math.min(Math.max(Math.round(numeric), 1), maxPosition);
  }

  private normalizeGameIds(list: Movie[]) {
    return list.map((movie, index) => ({
      id: index + 1,
      title: movie.title,
      notes: this.normalizeText(movie.notes),
      tags: Array.isArray(movie.tags) ? movie.tags.filter(tag => typeof tag === 'string' && tag.trim()).map(tag => tag.trim()) : [],
      platform: this.normalizeText(movie.platform),
      format: this.normalizeFormat(movie.format),
      platinumed: !!movie.platinumed,
      difficulty: typeof movie.difficulty === 'number' ? movie.difficulty : null,
      time: typeof movie.time === 'number' ? movie.time : null,
      dlc: !!movie.dlc,
      dlcs: Array.isArray(movie.dlcs) ? movie.dlcs.map(d => ({
        name: String(d.name ?? ''),
        owned: !!d.owned,
        difficulty: typeof d.difficulty === 'number' ? d.difficulty : null,
        time: typeof d.time === 'number' ? d.time : null,
      })) : [],
      coopPartners: Array.isArray(movie.coopPartners) ? movie.coopPartners.filter(p => typeof p === 'string') : [],
    }));
  }

  private gameIdsChanged(original: Movie[], normalized: Movie[]) {
    return original.length !== normalized.length || original.some((movie, index) =>
      movie.id !== normalized[index]?.id
    );
  }

  // ── Game tracker — brush tagging ────────────────────────
  public toggleBrush(label: string) {
    this.activeBrush = this.activeBrush === label ? null : label;
  }

  public handleGameCardBrushClick(movie: Movie, event: Event) {
    if (!this.activeBrush || this.isReadOnly) return;
    const target = event.target as HTMLElement;
    if (target.closest('.item-actions')) return;
    event.stopPropagation();
    const tags = [...(movie.tags ?? [])];
    const idx = tags.indexOf(this.activeBrush);
    if (idx >= 0) tags.splice(idx, 1); else tags.push(this.activeBrush);
    this.movies.update(list => list.map(m => m.id === movie.id ? { ...m, tags } : m));
    this.save();
  }

  public get gameProgress(): { tagged: number; total: number } {
    if (!this.activeBrush) return { tagged: 0, total: 0 };
    const all = this.movies();
    return { tagged: all.filter(m => (m.tags ?? []).includes(this.activeBrush!)).length, total: all.length };
  }

  public bucketCount(label: string): number {
    return this.movies().filter(m => (m.tags ?? []).includes(label)).length;
  }

  // ── Game tracker — color helpers ────────────────────────
  public diffColor(d: number | null): { bg: string; text: string; border: string } {
    if (d == null) return { bg: 'rgba(255,255,255,0.05)', text: '#7a7b9a', border: 'rgba(255,255,255,0.1)' };
    if (d <= 3) return { bg: 'rgba(34,197,94,0.12)',   text: '#4ade80', border: 'rgba(34,197,94,0.4)'  };
    if (d <= 5) return { bg: 'rgba(234,179,8,0.12)',   text: '#fbbf24', border: 'rgba(234,179,8,0.4)'  };
    if (d <= 7) return { bg: 'rgba(249,115,22,0.12)',  text: '#fb923c', border: 'rgba(249,115,22,0.4)' };
    return              { bg: 'rgba(239,68,68,0.12)',   text: '#f87171', border: 'rgba(239,68,68,0.4)'  };
  }

  public timeColor(h: number | null): { bg: string; text: string; border: string } {
    if (h == null) return { bg: 'rgba(255,255,255,0.05)', text: '#7a7b9a', border: 'rgba(255,255,255,0.1)' };
    if (h <= 15) return { bg: 'rgba(34,197,94,0.12)',  text: '#4ade80', border: 'rgba(34,197,94,0.4)'  };
    if (h <= 25) return { bg: 'rgba(234,179,8,0.12)',  text: '#fbbf24', border: 'rgba(234,179,8,0.4)'  };
    if (h <= 35) return { bg: 'rgba(249,115,22,0.12)', text: '#fb923c', border: 'rgba(249,115,22,0.4)' };
    return              { bg: 'rgba(239,68,68,0.12)',  text: '#f87171', border: 'rgba(239,68,68,0.4)'  };
  }

  public ownedDlcCount(movie: Movie): number {
    return (movie.dlcs ?? []).filter(d => d.owned).length;
  }

  // ── Game tracker — card view ──────────────────────────────
  public gameSortMode: 'tag' | 'alpha' = 'tag';
  public gameCoopFilter: string | null = null;

  public get gameTotalProgress(): { tagged: number; total: number } {
    const all = this.movies();
    return { tagged: all.filter(m => (m.tags ?? []).length > 0).length, total: all.length };
  }

  public get gameFiltered(): Movie[] {
    const base = this.filtered;
    if (!this.gameCoopFilter) return base;
    const cf = this.gameCoopFilter;
    return base.filter(m => (m.coopPartners ?? []).includes(cf));
  }

  public get gameGrouped(): Array<{ label: string; bg: string; border: string; games: Movie[] }> {
    const sections = this.gameBuckets.map(b => ({ label: b.label, bg: b.bg, border: b.border, games: [] as Movie[] }));
    const map = new Map(sections.map(s => [s.label, s]));
    const untagged: (typeof sections)[0] = { label: 'Untagged', bg: '#525252', border: '#3d3d3d', games: [] };
    for (const movie of this.gameFiltered) {
      const firstTag = (movie.tags ?? [])[0];
      if (!firstTag) { untagged.games.push(movie); continue; }
      const section = map.get(firstTag);
      if (section) section.games.push(movie); else untagged.games.push(movie);
    }
    return [...sections, untagged].filter(s => s.games.length > 0);
  }

  public get gameAlphaSorted(): Movie[] {
    return [...this.gameFiltered].sort((a, b) => a.title.localeCompare(b.title));
  }

  public getBucketBg(label: string): string {
    return this.gameBuckets.find(b => b.label === label)?.bg ?? '#64748b';
  }

  public hasGameChips(movie: Movie): boolean {
    return movie.difficulty != null || movie.time != null ||
      (movie.dlcs?.length ?? 0) > 0 || (movie.coopPartners?.length ?? 0) > 0;
  }

  public removeTagFromCard(movie: Movie, tag: string): void {
    const tags = (movie.tags ?? []).filter(t => t !== tag);
    this.movies.update(list => list.map(m => m.id === movie.id ? { ...m, tags } : m));
    void this.save();
  }

  // ── Game tracker — modal DLC / co-op helpers ────────────
  public toggleModalCoopPartner(partner: string) {
    const idx = this.modalCoopPartners.indexOf(partner);
    if (idx >= 0) this.modalCoopPartners = this.modalCoopPartners.filter(p => p !== partner);
    else this.modalCoopPartners = [...this.modalCoopPartners, partner];
  }

  public addModalDlc() {
    const name = this.modalNewDlcName.trim();
    if (!name) return;
    this.modalDlcs = [...this.modalDlcs, { name, owned: false, difficulty: null, time: null }];
    this.modalNewDlcName = '';
  }

  public removeModalDlc(index: number) {
    this.modalDlcs = this.modalDlcs.filter((_, i) => i !== index);
  }

  public toggleModalDlcOwned(index: number) {
    this.modalDlcs = this.modalDlcs.map((d, i) => i === index ? { ...d, owned: !d.owned } : d);
  }

  // ── Export helpers ───────────────────────────────────────
  public exportPlatsCsv() {
    const rows = [['#', 'Date', 'Title', 'Source', 'Co-op']];
    for (const e of this.filteredPlatLogEntries) rows.push([String(e.no), e.date, e.title, e.source, e.coop]);
    this.downloadFile('plat-log.csv', rows.map(r => r.map(c => `"${c.replace(/"/g, '""')}"`).join(',')).join('\n'), 'text/csv');
  }

  public exportGamesCsv() {
    const rows = [['#', 'Title', 'Platform', 'Format', 'Platinumed', 'Difficulty', 'Time (h)', 'Buckets', 'Co-op', 'Notes']];
    for (const g of this.filtered) {
      const buckets = (g.tags ?? []).filter(t => GAME_BUCKETS.some(b => b.label === t)).join('; ');
      const coop = (g.coopPartners ?? []).join(', ');
      rows.push([String(g.id), g.title, g.platform ?? '', g.format ?? '', g.platinumed ? 'Yes' : 'No',
        g.difficulty != null ? String(g.difficulty) : '', g.time != null ? String(g.time) : '', buckets, coop, g.notes ?? '']);
    }
    this.downloadFile('games.csv', rows.map(r => r.map(c => `"${c.replace(/"/g, '""')}"`).join(',')).join('\n'), 'text/csv');
  }

  private downloadFile(filename: string, content: string, mimeType: string) {
    const blob = new Blob([content], { type: mimeType });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url; a.download = filename; a.click();
    URL.revokeObjectURL(url);
  }

  // ── Backup & sync ────────────────────────────────────────
  public exportGamesBackup() {
    this.downloadFile('games-backup.json', JSON.stringify({ version: 1, games: this.movies() }, null, 2), 'application/json');
  }

  public importGamesBackup() {
    this.backupImportError = '';
    try {
      const parsed = JSON.parse(this.backupImportText);
      const games = Array.isArray(parsed.games) ? parsed.games : Array.isArray(parsed) ? parsed : null;
      if (!games) { this.backupImportError = 'Invalid format — expected { games: [...] }'; return; }
      const validated = games.filter((g: any) => g && typeof g.title === 'string');
      this.movies.set(this.normalizeGameIds(validated));
      this.save();
      this.backupImportText = '';
      this.showBackupModal = false;
    } catch {
      this.backupImportError = 'Invalid JSON. Please check the format.';
    }
  }
}
