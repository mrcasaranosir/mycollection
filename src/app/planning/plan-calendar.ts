import { Component, DestroyRef, computed, inject, signal } from '@angular/core';
import { CdkDrag, CdkDragDrop, CdkDragPlaceholder, CdkDropList, CdkDropListGroup } from '@angular/cdk/drag-drop';
import { MONTHS, PlanEntry, WEEKDAYS, daysInMonth, formatDate, isoDate, parseIso, posterUrl, todayIso, releaseKindLabel } from './plan-model';
import { PlanStore } from './plan-store.service';
import { PlanUi } from './plan-ui.service';
import { PlanMenu, entryMenuItems } from './plan-shared';
import { PlanSuggestionsComponent } from './plan-suggest';

interface ReleaseMarker { title: string; kind: 'theatrical' | 'physical'; provisional: boolean; posterPath: string | null }

interface Day {
  iso: string;
  day: number;
  inMonth: boolean;
  isToday: boolean;
  isWeekend: boolean;
  entries: PlanEntry[];
  releases: ReleaseMarker[];
}

@Component({
  selector: 'pl-calendar',
  standalone: true,
  imports: [CdkDropListGroup, CdkDropList, CdkDrag, CdkDragPlaceholder, PlanSuggestionsComponent],
  template: `
    <div class="pl-cal-head">
      <div class="pl-cal-nav">
        <button type="button" class="pl-icon-btn" (click)="step(-1)" aria-label="Previous month"><i class="pi pi-chevron-left"></i></button>
        <select class="pl-select pl-select--title" [value]="ui.calMonth()" (change)="ui.setCalMonth(+$any($event.target).value)" aria-label="Month">
          @for (m of months; track $index) { <option [value]="$index + 1" [selected]="$index + 1 === ui.calMonth()">{{ m }}</option> }
        </select>
        <select class="pl-select pl-select--title" [value]="store.year()" (change)="store.setYear(+$any($event.target).value)" aria-label="Year">
          @for (y of years(); track y) { <option [value]="y" [selected]="y === store.year()">{{ y }}</option> }
        </select>
        <button type="button" class="pl-icon-btn" (click)="step(1)" aria-label="Next month"><i class="pi pi-chevron-right"></i></button>
        <button type="button" class="pl-btn pl-btn--ghost" (click)="goToday()">Today</button>
      </div>
      <div class="pl-cal-tools">
        <div class="pl-seg" role="group" aria-label="Month layout">
          <button type="button" [class.is-on]="mode() === 'grid'" [attr.aria-pressed]="mode() === 'grid'" (click)="setMode('grid')"><i class="pi pi-th-large"></i>Posters</button>
          <button type="button" [class.is-on]="mode() === 'agenda'" [attr.aria-pressed]="mode() === 'agenda'" (click)="setMode('agenda')"><i class="pi pi-list"></i>Agenda</button>
        </div>
      </div>
    </div>

    <div class="pl-month-theme">
      @if (theme(); as t) {
        <span class="pl-month-theme__label">Theme</span><strong>{{ t }}</strong>
      } @else {
        <span class="pl-muted">No theme for {{ months[ui.calMonth() - 1] }}</span>
      }
      @if (store.themesAvailable()) {
        <button type="button" class="pl-link-btn" (click)="ui.themeEdit.set(ui.calMonth())">{{ theme() ? 'Edit' : 'Add a theme' }}</button>
      }
    </div>

    <div class="pl-legend" aria-label="Key">
      <span><i class="pl-key pl-key--home"></i>Home viewing</span>
      <span><i class="pl-key pl-key--cinema"></i>Cinema viewing</span>
      <span><i class="pl-key pl-key--theatrical"></i>In cinemas</span>
      <span><i class="pl-key pl-key--physical"></i>On Blu-ray</span>
      <span><i class="pl-key pl-key--done"></i>Watched</span>
    </div>

    <div class="pl-cal" cdkDropListGroup>
      @if (mode() === 'grid') {
        <div class="pl-cal-grid" role="grid" [attr.aria-label]="monthTitle()">
          @for (w of weekdays; track w) { <div class="pl-cal-grid__wd" role="columnheader">{{ w }}</div> }
          @for (d of days(); track d.iso) {
            <div class="pl-day" role="gridcell" [class.is-out]="!d.inMonth" [class.is-today]="d.isToday" [class.is-weekend]="d.isWeekend"
                 (click)="d.inMonth && ui.openAdd({ date: d.iso })" [attr.aria-label]="dayLabel(d)">
              <span class="pl-day__num">{{ d.day }}</span>
              @for (r of d.releases; track r.title) {
                <span class="pl-release" [class.pl-release--physical]="r.kind === 'physical'" [attr.title]="releaseTip(r)" (click)="$event.stopPropagation()">
                  <i class="pi" [class.pi-ticket]="r.kind === 'theatrical'" [class.pi-box]="r.kind === 'physical'"></i>{{ r.title }}@if (r.provisional) {<em>*</em>}
                </span>
              }
              <div class="pl-day__list" cdkDropList [id]="'d-' + d.iso" [cdkDropListData]="d" [cdkDropListDisabled]="!d.inMonth" (cdkDropListDropped)="dropOnDay($event)">
                @for (e of d.entries; track e.id; let i = $index) {
                  <div class="pl-cal-film" [class.is-hidden]="i >= 2 && expanded() !== d.iso" [class.is-solo]="d.entries.length === 1" cdkDrag [cdkDragData]="e" [cdkDragDisabled]="ui.touch" [class.is-cinema]="e.viewingType === 'cinema'" [class.is-done]="e.status !== 'planned'"
                       (click)="$event.stopPropagation(); ui.entryOpen.set(e.id)" [attr.title]="e.title + (e.viewingType === 'cinema' ? ' (cinema)' : '')">
                    <div class="pl-drag-placeholder pl-drag-placeholder--tile" *cdkDragPlaceholder></div>
                    @if (poster(e); as src) { <img [src]="src" alt="" loading="lazy" draggable="false" /> } @else { <span class="pl-cal-film__noimg"><i class="pi pi-video"></i></span> }
                    <span class="pl-cal-film__title">{{ e.title }}</span>
                    @if (e.status === 'watched') { <i class="pi pi-check pl-cal-film__state"></i> }
                    @if (e.status === 'skipped') { <i class="pi pi-minus pl-cal-film__state"></i> }
                    @if (e.viewingType === 'cinema') { <i class="pi pi-ticket pl-cal-film__type"></i> }
                  </div>
                }
              </div>
              @if (d.entries.length > 2) {
                <button type="button" class="pl-day__more" (click)="$event.stopPropagation(); expanded.set(expanded() === d.iso ? null : d.iso)"
                        [attr.aria-expanded]="expanded() === d.iso">
                  {{ expanded() === d.iso ? 'Show less' : '+' + (d.entries.length - 2) + ' more' }}
                </button>
              }
            </div>
          }
        </div>
      } @else {
        <div class="pl-agenda">
          @for (d of agendaDays(); track d.iso) {
            <section class="pl-agenda__day" [class.is-today]="d.isToday">
              <h3 class="pl-agenda__date">{{ fmtDay(d.iso) }}@if (d.isToday) { <span class="pl-pill">Today</span> }</h3>
              @for (r of d.releases; track r.title) {
                <div class="pl-agenda__release" [class.pl-release--physical]="r.kind === 'physical'">
                  <i class="pi" [class.pi-ticket]="r.kind === 'theatrical'" [class.pi-box]="r.kind === 'physical'"></i>
                  {{ kindLabel(r.kind) }}: <strong>{{ r.title }}</strong>@if (r.provisional) { <em> (provisional)</em> }
                </div>
              }
              <div class="pl-agenda__list" cdkDropList [id]="'a-' + d.iso" [cdkDropListData]="d" (cdkDropListDropped)="dropOnDay($event)">
                @for (e of d.entries; track e.id) {
                  <div class="pl-agenda__film" cdkDrag [cdkDragData]="e" [cdkDragDisabled]="ui.touch" [class.is-done]="e.status !== 'planned'" [class.is-cinema]="e.viewingType === 'cinema'">
                    <div class="pl-drag-placeholder" *cdkDragPlaceholder></div>
                    @if (poster(e); as src) { <img [src]="src" alt="" loading="lazy" draggable="false" /> } @else { <span class="pl-cal-film__noimg"><i class="pi pi-video"></i></span> }
                    <button type="button" class="pl-agenda__main" (click)="ui.entryOpen.set(e.id)">
                      <span class="pl-row__title">{{ e.title }} @if (e.releaseYear) { <span class="pl-row__year">{{ e.releaseYear }}</span> }</span>
                      <span class="pl-row__meta">
                        <span class="pl-meta">{{ e.viewingType === 'cinema' ? 'Cinema' : 'Home' }}</span>
                        @if (e.status === 'watched') { <span class="pl-meta pl-meta--done">Watched</span> }
                        @if (e.status === 'skipped') { <span class="pl-meta pl-meta--muted">Skipped</span> }
                        @if (groupName(e); as g) { <span class="pl-meta pl-meta--muted">{{ g }}</span> }
                      </span>
                    </button>
                    <button type="button" class="pl-icon-btn" (click)="openMenu($event, e)" aria-label="More options"><i class="pi pi-ellipsis-h"></i></button>
                  </div>
                }
              </div>
            </section>
          } @empty {
            <div class="pl-empty-note">
              <i class="pi pi-calendar"></i>
              <p>Nothing is scheduled on a day in {{ monthTitle() }} yet.</p>
              <p class="pl-muted">Give films a date from the list below, or add a film.</p>
            </div>
          }
        </div>
      }

      <section class="pl-tray" [attr.aria-label]="'Unscheduled in ' + monthTitle()">
        <header class="pl-tray__head">
          <h3>Unscheduled this month <span class="pl-count">{{ unscheduled().length }}</span></h3>
          <span class="pl-muted">{{ ui.touch ? 'Tap “Schedule” to pick a day, or tap a film for its details.' : mode() === 'grid' ? 'Drag a film onto a day to schedule it. Drag it back here to clear the date.' : 'Use “Schedule” to pick a day, or drag a film onto a day.' }}</span>
        </header>
        <div class="pl-tray__list" cdkDropList id="tray" [cdkDropListData]="null" cdkDropListOrientation="mixed" (cdkDropListDropped)="dropOnTray($event)">
          @for (e of unscheduled(); track e.id) {
            <div class="pl-tray__film" cdkDrag [cdkDragData]="e" [cdkDragDisabled]="ui.touch" [class.is-done]="e.status !== 'planned'" [class.is-cinema]="e.viewingType === 'cinema'">
              <div class="pl-drag-placeholder pl-drag-placeholder--tile" *cdkDragPlaceholder></div>
              @if (poster(e); as src) { <img [src]="src" alt="" loading="lazy" draggable="false" /> } @else { <span class="pl-cal-film__noimg"><i class="pi pi-video"></i></span> }
              <button type="button" class="pl-tray__title" (click)="ui.entryOpen.set(e.id)">{{ e.title }}</button>
              @if (mode() === 'agenda' || ui.touch) {
                <label class="pl-tray__date">
                  <span class="pl-sr">Schedule {{ e.title }}</span>
                  <input type="date" [min]="monthStart()" [max]="monthEnd()" (change)="schedule(e, $any($event.target).value)" />
                  <span class="pl-btn pl-btn--small"><i class="pi pi-calendar-plus"></i>Schedule</span>
                </label>
              }
            </div>
          } @empty {
            <p class="pl-muted pl-tray__empty">
              @if (monthCount() === 0) { No films planned for {{ monthTitle() }} yet. } @else { Every film this month has a day. }
              <button type="button" class="pl-link-btn" (click)="ui.openAdd({ month: ui.calMonth() })">Add a film</button>
            </p>
          }
        </div>
      </section>
    </div>
    <pl-suggestions [month]="ui.calMonth()" />
  `,
})
export class PlanCalendarComponent {
  public readonly store = inject(PlanStore);
  public readonly ui = inject(PlanUi);
  private readonly menu = inject(PlanMenu);
  public readonly months = MONTHS;
  public readonly weekdays = WEEKDAYS;

  public readonly narrow = signal(false);
  /** Phones start on the readable agenda, but the poster calendar stays one tap away. */
  private readonly phoneMode = signal<'grid' | 'agenda'>((localStorage.getItem('plan.calModePhone') as 'grid' | 'agenda') || 'agenda');
  public readonly mode = computed(() => (this.narrow() ? this.phoneMode() : this.ui.calMode()));
  public readonly expanded = signal<string | null>(null);
  public readonly theme = computed(() => { this.store.months(); return this.store.monthInfo(this.ui.calMonth())?.theme ?? null; });

  public setMode(m: 'grid' | 'agenda') {
    if (this.narrow()) { this.phoneMode.set(m); localStorage.setItem('plan.calModePhone', m); }
    else this.ui.setCalMode(m);
  }

  constructor() {
    const mq = window.matchMedia('(max-width: 760px)');
    const update = () => this.narrow.set(mq.matches);
    update();
    mq.addEventListener('change', update);
    inject(DestroyRef).onDestroy(() => mq.removeEventListener('change', update));
  }

  public readonly years = computed(() => {
    const now = new Date().getFullYear();
    const set = new Set<number>([...this.store.knownYears(), this.store.year()]);
    for (let y = now - 1; y <= now + 5; y++) set.add(y);
    return [...set].sort((a, b) => a - b);
  });

  public readonly monthTitle = computed(() => `${MONTHS[this.ui.calMonth() - 1]} ${this.store.year()}`);
  public readonly monthStart = computed(() => isoDate(this.store.year(), this.ui.calMonth(), 1));
  public readonly monthEnd = computed(() => isoDate(this.store.year(), this.ui.calMonth(), daysInMonth(this.store.year(), this.ui.calMonth())));
  public readonly monthCount = computed(() => this.store.entries().filter(e => e.month === this.ui.calMonth()).length);

  public readonly unscheduled = computed(() => {
    const groups = this.store.groupById();
    return this.store.entries()
      .filter(e => e.month === this.ui.calMonth() && !e.viewDate && this.ui.matches(e, e.groupId != null ? groups.get(e.groupId) : null))
      .sort((a, b) => {
        const ga = a.groupId != null ? groups.get(a.groupId)?.sortOrder ?? 0 : a.sortOrder;
        const gb = b.groupId != null ? groups.get(b.groupId)?.sortOrder ?? 0 : b.sortOrder;
        return ga - gb || a.sortOrder - b.sortOrder;
      });
  });

  private readonly releaseMap = computed(() => {
    const map = new Map<string, ReleaseMarker[]>();
    const add = (iso: string, r: ReleaseMarker) => {
      const list = map.get(iso) ?? [];
      if (!list.some(x => x.title === r.title && x.kind === r.kind)) list.push(r);
      map.set(iso, list);
    };
    for (const e of this.store.entries()) {
      if (e.isNewRelease && e.releaseDate) {
        add(e.releaseDate, { title: e.title, kind: e.releaseKind ?? 'theatrical', provisional: e.releaseStatus !== 'confirmed', posterPath: e.posterPath });
      }
    }
    for (const g of this.store.groups()) {
      if (g.releaseTitle && g.releaseDate) {
        add(g.releaseDate, { title: g.releaseTitle, kind: g.releaseKind ?? 'theatrical', provisional: g.releaseStatus !== 'confirmed', posterPath: g.artworkPath });
      }
    }
    return map;
  });

  public readonly days = computed<Day[]>(() => {
    const year = this.store.year();
    const month = this.ui.calMonth();
    const first = new Date(year, month - 1, 1);
    const lead = (first.getDay() + 6) % 7; // Monday-first
    const total = daysInMonth(year, month);
    const cells = Math.ceil((lead + total) / 7) * 7;
    const today = todayIso();
    const groups = this.store.groupById();
    const byDate = new Map<string, PlanEntry[]>();
    for (const e of this.store.entries()) {
      if (!e.viewDate || !this.ui.matches(e, e.groupId != null ? groups.get(e.groupId) : null)) continue;
      const list = byDate.get(e.viewDate) ?? [];
      list.push(e);
      byDate.set(e.viewDate, list);
    }
    const out: Day[] = [];
    for (let i = 0; i < cells; i++) {
      const dt = new Date(year, month - 1, 1 - lead + i);
      const iso = isoDate(dt.getFullYear(), dt.getMonth() + 1, dt.getDate());
      const inMonth = dt.getMonth() + 1 === month;
      out.push({
        iso, day: dt.getDate(), inMonth, isToday: iso === today, isWeekend: i % 7 >= 5,
        entries: inMonth ? (byDate.get(iso) ?? []).sort((a, b) => a.sortOrder - b.sortOrder) : [],
        releases: inMonth ? this.releaseMap().get(iso) ?? [] : [],
      });
    }
    return out;
  });

  public readonly agendaDays = computed(() => this.days().filter(d => d.inMonth && (d.entries.length || d.releases.length)));

  public poster(e: PlanEntry) { return posterUrl(e.posterPath, 'w154'); }
  public fmtDay(iso: string) { return formatDate(iso, { weekday: true }); }
  public kindLabel(k: 'theatrical' | 'physical') { return releaseKindLabel(k); }
  public groupName(e: PlanEntry) { return e.groupId != null ? this.store.groupById().get(e.groupId)?.name ?? null : null; }

  public releaseTip(r: ReleaseMarker) {
    return `${releaseKindLabel(r.kind)}: ${r.title}${r.provisional ? ' (provisional date)' : ''}`;
  }

  public dayLabel(d: Day) {
    const n = d.entries.length;
    return `${formatDate(d.iso, { weekday: true })}${n ? `, ${n} ${n === 1 ? 'film' : 'films'}` : ''}. Add a film`;
  }

  public step(delta: number) {
    let m = this.ui.calMonth() + delta;
    let y = this.store.year();
    if (m < 1) { m = 12; y--; }
    if (m > 12) { m = 1; y++; }
    this.ui.setCalMonth(m);
    if (y !== this.store.year()) this.store.setYear(y);
  }

  public goToday() {
    const t = parseIso(todayIso());
    this.ui.setCalMonth(t.m);
    if (t.y !== this.store.year()) this.store.setYear(t.y);
  }

  public schedule(e: PlanEntry, iso: string) {
    if (!iso) return;
    void this.store.updateEntry(e.id, { viewDate: iso }, `Scheduled ${e.title} for ${formatDate(iso, { weekday: true })}`);
  }

  public dropOnDay(event: CdkDragDrop<Day>) {
    const e = event.item.data as PlanEntry;
    const day = event.container.data;
    if (!day || day.iso === e.viewDate) return;
    this.schedule(e, day.iso);
  }

  public dropOnTray(event: CdkDragDrop<null>) {
    const e = event.item.data as PlanEntry;
    if (!e.viewDate) return;
    void this.store.updateEntry(e.id, { viewDate: null, month: this.ui.calMonth() }, `Unscheduled ${e.title}`);
  }

  public openMenu(event: Event, e: PlanEntry) {
    this.menu.open(event, entryMenuItems(e, this.store, this.ui));
  }
}
