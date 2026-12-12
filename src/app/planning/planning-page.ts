import { Component, HostListener, ViewEncapsulation, computed, inject, signal } from '@angular/core';
import { SiteNavComponent } from '../site-nav/site-nav';
import { Router } from '@angular/router';
import { PlanView, formatDate, progressOf } from './plan-model';
import { PlanStore } from './plan-store.service';
import { PlanUi, StatusFilter, TypeFilter } from './plan-ui.service';
import { PlanMenuHostComponent, PlanProgressComponent } from './plan-shared';
import { PlanListComponent } from './plan-list';
import { PlanYearComponent } from './plan-year';
import { PlanCalendarComponent } from './plan-calendar';
import { PlanPlansComponent } from './plan-plans';
import {
  PlanAddDialogComponent, PlanConfirmDialogComponent, PlanDuplicateDialogComponent, PlanEntryDialogComponent,
  PlanGroupDialogComponent, PlanMoveDialogComponent, PlanScheduleDialogComponent, PlanThemeDialogComponent,
} from './plan-dialogs';

@Component({
  selector: 'pl-page',
  standalone: true,
  encapsulation: ViewEncapsulation.None,
  styleUrl: './planning.scss',
  imports: [SiteNavComponent, 
    PlanListComponent, PlanYearComponent, PlanCalendarComponent, PlanPlansComponent, PlanProgressComponent, PlanMenuHostComponent,
    PlanAddDialogComponent, PlanEntryDialogComponent, PlanGroupDialogComponent, PlanMoveDialogComponent,
    PlanScheduleDialogComponent, PlanDuplicateDialogComponent, PlanConfirmDialogComponent, PlanThemeDialogComponent,
  ],
  template: `
    <app-site-nav />
    <div class="pl">

      <header class="pl-head">
        <div class="pl-head__title">
          <h1>Planning</h1>
          @if (store.saving() > 0) { <span class="pl-saving"><i class="pi pi-spin pi-spinner"></i>Saving…</span> }
          <div class="pl-year" role="group" aria-label="Year">
            <button type="button" class="pl-icon-btn" (click)="store.setYear(store.year() - 1)" aria-label="Previous year"><i class="pi pi-chevron-left"></i></button>
            <select class="pl-select pl-select--year" [value]="store.year()" (change)="store.setYear(+$any($event.target).value)" aria-label="Planning year">
              @for (y of years(); track y) { <option [value]="y" [selected]="y === store.year()">{{ y }}</option> }
            </select>
            <button type="button" class="pl-icon-btn" (click)="store.setYear(store.year() + 1)" aria-label="Next year"><i class="pi pi-chevron-right"></i></button>
          </div>
        </div>
        @if (store.loaded() && yearProgress().total) {
          <div class="pl-head__summary">
            <span><strong>{{ yearProgress().total }}</strong> planned</span>
            <span><strong>{{ yearProgress().watched }}</strong> watched</span>
            @if (yearProgress().skipped) { <span><strong>{{ yearProgress().skipped }}</strong> skipped</span> }
            <span><strong>{{ unscheduled() }}</strong> without a date</span>
            <pl-progress [p]="yearProgress()" />
          </div>
        }
        <div class="pl-head__actions">
          <div class="pl-seg pl-seg--views" role="tablist" aria-label="Planner mode">
            @for (v of views; track v.key) {
              <button type="button" role="tab" [attr.aria-selected]="ui.view() === v.key" [class.is-on]="ui.view() === v.key" (click)="ui.setView(v.key)">
                <i class="pi {{ v.icon }}" aria-hidden="true"></i><span>{{ v.label }}</span>
              </button>
            }
          </div>
          <button type="button" class="pl-btn pl-btn--ghost pl-plans-link" [class.is-on]="ui.view() === 'plans'" [attr.aria-pressed]="ui.view() === 'plans'" (click)="ui.setView('plans')">
            <i class="pi pi-ticket" aria-hidden="true"></i><span>Plans &amp; releases</span>
          </button>
          <span class="pl-spacer"></span>
          <button type="button" class="pl-btn" (click)="ui.groupEdit.set({ id: null })"><i class="pi pi-folder-plus"></i><span>Create plan</span></button>
          <button type="button" class="pl-btn pl-btn--primary" (click)="ui.openAdd({ month: ui.defaultMonth() })"><i class="pi pi-plus"></i><span>Add film</span></button>
        </div>
        <div class="pl-filters">
          <label class="pl-search">
            <i class="pi pi-search"></i>
            <input type="search" [value]="ui.search()" (input)="ui.search.set($any($event.target).value)" [placeholder]="'Search ' + store.year() + '…'" aria-label="Search this year" />
          </label>
          <select class="pl-select" [value]="ui.statusFilter()" (change)="ui.statusFilter.set($any($event.target).value)" aria-label="Status filter">
            <option value="all">All films</option>
            <option value="incomplete">Not watched yet</option>
            <option value="completed">Watched or skipped</option>
            <option value="unscheduled">No viewing date</option>
          </select>
          <select class="pl-select" [value]="ui.typeFilter()" (change)="ui.typeFilter.set($any($event.target).value)" aria-label="Viewing filter">
            <option value="all">Home &amp; cinema</option>
            <option value="home">Home viewing</option>
            <option value="cinema">Cinema</option>
            <option value="new">New releases</option>
          </select>
          <label class="pl-toggle"><input type="checkbox" [checked]="ui.showCompleted()" (change)="ui.setShowCompleted(!ui.showCompleted())" /><span>Show completed</span></label>
          @if (ui.filtersActive()) { <button type="button" class="pl-link-btn" (click)="ui.clearFilters()">Clear filters</button> }
        </div>
      </header>

      @for (s of store.diarySuggestions(); track s.entryId) {
        <div class="pl-notice">
          <i class="pi pi-book"></i>
          <span>You logged <strong>{{ s.title }}</strong> on {{ fmt(s.watchedDate) }}. Count it as this year’s planned viewing?</span>
          <button type="button" class="pl-btn pl-btn--small pl-btn--primary" (click)="store.acceptSuggestion(s)">Mark watched</button>
          <button type="button" class="pl-btn pl-btn--small pl-btn--ghost" (click)="store.dismissSuggestion(s)">Not this one</button>
        </div>
      }

      <main class="pl-main">
        @if (store.error()) {
          <div class="pl-error-note">
            <p>{{ store.error() }}</p>
            <button type="button" class="pl-btn" (click)="store.load()"><i class="pi pi-refresh"></i>Try again</button>
          </div>
        } @else if (!store.loaded() || (store.loading() && !store.entries().length && !store.groups().length)) {
          <div class="pl-loading"><i class="pi pi-spin pi-spinner"></i>Loading {{ store.year() }}…</div>
        } @else {
          @if (!store.entries().length && !store.groups().length && ui.view() === 'list') {
            <div class="pl-empty-note pl-empty-note--year">
              <i class="pi pi-calendar-plus"></i>
              <p>Nothing planned for {{ store.year() }} yet.</p>
              <p class="pl-muted">Add films straight to a month, or create a plan such as a franchise rewatch, then fill it.</p>
              <div class="pl-empty-note__actions">
                <button type="button" class="pl-btn pl-btn--primary" (click)="ui.openAdd({})"><i class="pi pi-plus"></i>Add films</button>
                <button type="button" class="pl-btn" (click)="ui.groupEdit.set({ id: null })"><i class="pi pi-folder-plus"></i>Create a plan</button>
              </div>
            </div>
          }
          @switch (ui.view()) {
            @case ('list') { <pl-list /> }
            @case ('calendar') {
              <div class="pl-seg pl-seg--sub" role="tablist" aria-label="Calendar view">
                <button type="button" role="tab" [attr.aria-selected]="ui.calView() === 'year'" [class.is-on]="ui.calView() === 'year'" (click)="ui.setCalView('year')"><i class="pi pi-th-large" aria-hidden="true"></i>Year at a glance</button>
                <button type="button" role="tab" [attr.aria-selected]="ui.calView() === 'month'" [class.is-on]="ui.calView() === 'month'" (click)="ui.setCalView('month')"><i class="pi pi-calendar" aria-hidden="true"></i>Monthly planner</button>
              </div>
              @if (ui.calView() === 'year') { <pl-year /> } @else { <pl-calendar /> }
            }
            @case ('plans') { <pl-plans /> }
          }
        }
      </main>

      <p class="pl-attrib">Release dates and posters via <a href="https://www.themoviedb.org/" target="_blank" rel="noopener">TMDb</a>. This product uses the TMDb API but is not endorsed or certified by TMDb.</p>

      @if (ui.selecting()) {
        <div class="pl-bulk" role="region" aria-label="Selected films">
          <span class="pl-bulk__count">{{ ui.selected().size }} selected</span>
          <button type="button" class="pl-btn pl-btn--small" [disabled]="!ui.selected().size" (click)="ui.moveOpen.set({ kind: 'entries', ids: selectedIds() })"><i class="pi pi-arrow-right-arrow-left"></i>Move</button>
          <button type="button" class="pl-btn pl-btn--small" [disabled]="!ui.selected().size" (click)="ui.scheduleOpen.set({ entryIds: selectedIds() })"><i class="pi pi-calendar-plus"></i>Dates</button>
          <button type="button" class="pl-btn pl-btn--small" [disabled]="!ui.selected().size" (click)="bulkStatus('watched')"><i class="pi pi-check"></i>Watched</button>
          <button type="button" class="pl-btn pl-btn--small" [disabled]="!ui.selected().size" (click)="bulkStatus('skipped')"><i class="pi pi-forward"></i>Skip</button>
          <button type="button" class="pl-btn pl-btn--small pl-btn--danger" [disabled]="!ui.selected().size" (click)="bulkRemove()"><i class="pi pi-trash"></i>Remove</button>
          <button type="button" class="pl-btn pl-btn--small pl-btn--ghost" (click)="ui.endSelection()">Done</button>
        </div>
      }

      <div class="pl-toasts" aria-live="polite">
        @for (t of store.toasts(); track t.id) {
          <div class="pl-toast" [class.is-error]="t.error">
            <span>{{ t.message }}</span>
            @if (t.undo) { <button type="button" class="pl-link-btn" (click)="store.undo()">Undo</button> }
            <button type="button" class="pl-icon-btn" (click)="store.dismissToast(t.id)" aria-label="Dismiss"><i class="pi pi-times"></i></button>
          </div>
        }
      </div>

      <pl-menu-host />
      @if (ui.addOpen()) { <pl-add-dialog /> }
      @if (ui.entryOpen() != null) { <pl-entry-dialog /> }
      @if (ui.groupEdit()) { <pl-group-dialog /> }
      @if (ui.moveOpen()) { <pl-move-dialog /> }
      @if (ui.scheduleOpen()) { <pl-schedule-dialog /> }
      @if (ui.duplicateOpen() != null) { <pl-duplicate-dialog /> }
      @if (ui.themeEdit() != null) { <pl-theme-dialog /> }
      <pl-confirm-dialog />
    </div>
  `,
})
export class PlanningPageComponent {
  public readonly store = inject(PlanStore);
  public readonly ui = inject(PlanUi);
  private readonly router = inject(Router);

  public readonly views: { key: PlanView; label: string; icon: string }[] = [
    { key: 'list', label: 'List / Agenda', icon: 'pi-list' },
    { key: 'calendar', label: 'Calendar', icon: 'pi-calendar' },
  ];

  public readonly years = computed(() => {
    const now = new Date().getFullYear();
    const set = new Set<number>([...this.store.knownYears(), this.store.year()]);
    for (let y = now - 1; y <= now + 5; y++) set.add(y);
    return [...set].sort((a, b) => a - b);
  });

  public readonly yearProgress = computed(() => progressOf(this.store.entries()));
  public readonly unscheduled = computed(() => this.store.entries().filter(e => e.status === 'planned' && !e.viewDate).length);
  public readonly selectedIds = computed(() => [...this.ui.selected()]);

  constructor() {
    void this.store.load();
  }

  public fmt(d: string) { return formatDate(d, { year: true }); }
  public go(path: string) { void this.router.navigate([path]); }

  public bulkStatus(status: 'watched' | 'skipped') {
    void this.store.setStatus(this.selectedIds(), status);
    this.ui.endSelection();
  }

  public bulkRemove() {
    const ids = this.selectedIds();
    this.ui.confirm.set({
      title: `Remove ${ids.length} ${ids.length === 1 ? 'film' : 'films'} from the planner?`,
      message: 'They stay in your Blu-ray collection and Film Diary. You can undo this straight afterwards.',
      actions: [{ label: 'Remove', tone: 'danger', run: () => { void this.store.removeEntries(ids, `Removed ${ids.length} films from the planner`); this.ui.endSelection(); } }],
    });
  }

  @HostListener('document:keydown.escape')
  public onEscape() {
    if (this.ui.confirm()) this.ui.confirm.set(null);
    else if (this.ui.addOpen()) this.ui.addOpen.set(null);
    else if (this.ui.entryOpen() != null) this.ui.entryOpen.set(null);
    else if (this.ui.groupEdit()) this.ui.groupEdit.set(null);
    else if (this.ui.moveOpen()) this.ui.moveOpen.set(null);
    else if (this.ui.scheduleOpen()) this.ui.scheduleOpen.set(null);
    else if (this.ui.duplicateOpen() != null) this.ui.duplicateOpen.set(null);
    else if (this.ui.themeEdit() != null) { this.ui.themeEdit.set(null); this.ui.themeDraft.set(null); }
  }

  @HostListener('document:keydown', ['$event'])
  public onKey(event: KeyboardEvent) {
    const target = event.target as HTMLElement | null;
    if (target && ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName)) return;
    if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'z' && this.store.canUndo) {
      event.preventDefault();
      void this.store.undo();
    }
  }
}

export type { StatusFilter, TypeFilter };
