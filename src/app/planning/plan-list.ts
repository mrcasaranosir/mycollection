import { Component, computed, inject } from '@angular/core';
import { CdkDrag, CdkDragDrop, CdkDragHandle, CdkDragPlaceholder, CdkDropList, CdkDropListGroup } from '@angular/cdk/drag-drop';
import { MONTHS, PlanEntry, PlanGroup, Progress, planTypeIcon, planTypeLabel, progressOf, sortBetween } from './plan-model';
import { PlanStore } from './plan-store.service';
import { PlanUi } from './plan-ui.service';
import { PlanEntryRowComponent, PlanMenu, PlanProgressComponent, MenuItem } from './plan-shared';
import { PlanSuggestionsComponent } from './plan-suggest';

type Row =
  | { kind: 'entry'; key: string; entry: PlanEntry; group: PlanGroup | null }
  | { kind: 'group'; key: string; group: PlanGroup; progress: Progress; count: number; collapsed: boolean; otherMonths: number }
  | { kind: 'end'; key: string; group: PlanGroup };

interface MonthBlock {
  index: number;               // 1-12, or 0 for "Unscheduled this year"
  month: number | null;
  name: string;
  rows: Row[];
  progress: Progress;
  planned: number;
  completed: number;
  empty: boolean;
  hiddenByFilter: boolean;
  collapsed: boolean;
  theme: string | null;
}

/** Month value (null for unscheduled) from a drop-list id like "m-3" or "m-0". */
function monthOfList(id: string): number | null {
  const n = Number(id.slice(2));
  return n === 0 ? null : n;
}

@Component({
  selector: 'pl-list',
  standalone: true,
  imports: [CdkDropListGroup, CdkDropList, CdkDrag, CdkDragHandle, CdkDragPlaceholder, PlanEntryRowComponent, PlanProgressComponent, PlanSuggestionsComponent],
  template: `
    <div class="pl-toolbar">
      <div class="pl-toolbar__group">
        <button type="button" class="pl-btn pl-btn--ghost" (click)="ui.setAllMonths(false)"><i class="pi pi-angle-double-down"></i>Expand all</button>
        <button type="button" class="pl-btn pl-btn--ghost" (click)="ui.setAllMonths(true)"><i class="pi pi-angle-double-up"></i>Collapse all</button>
      </div>
      <div class="pl-toolbar__group">
        <label class="pl-toggle"><input type="checkbox" [checked]="ui.showPosters()" (change)="ui.setShowPosters(!ui.showPosters())" /><span>Posters</span></label>
        <label class="pl-select-wrap">
          <span class="pl-sr">Sort</span>
          <select class="pl-select" [value]="ui.sort()" (change)="ui.setSort($any($event.target).value)" aria-label="Sort films">
            <option value="manual">Manual order</option>
            <option value="alpha">A–Z</option>
            <option value="date">Viewing date</option>
            <option value="release">Release date</option>
            <option value="status">Completion</option>
          </select>
        </label>
        <button type="button" class="pl-btn pl-btn--ghost" [class.is-on]="ui.selecting()" (click)="ui.toggleSelecting()">
          <i class="pi pi-check-square"></i>{{ ui.selecting() ? 'Done selecting' : 'Select' }}
        </button>
      </div>
    </div>

    @if (!ui.touch && !canDrag() && ui.sort() === 'manual' && !ui.selecting()) {
      <p class="pl-hint"><i class="pi pi-info-circle"></i>Clear the search and filters to drag films around.</p>
    }
    @if (!ui.touch && ui.sort() !== 'manual') {
      <p class="pl-hint"><i class="pi pi-info-circle"></i>Sorted view — switch back to Manual order to drag films around.</p>
    }

    <pl-suggestions />

    <div class="pl-months" cdkDropListGroup>
      @for (block of blocks(); track block.index) {
        @if (!block.hiddenByFilter) {
          <section class="pl-month" [class.is-collapsed]="block.collapsed" [class.is-empty]="block.empty" [attr.aria-label]="block.name">
            <header class="pl-month__head">
              <button type="button" class="pl-month__toggle" (click)="ui.toggleMonth(block.index)" [attr.aria-expanded]="!block.collapsed">
                <i class="pi" [class.pi-chevron-down]="!block.collapsed" [class.pi-chevron-right]="block.collapsed"></i>
                <span class="pl-month__name">{{ block.name }}</span>
              </button>
              @if (block.month && store.themesAvailable()) {
                <button type="button" class="pl-month__theme" [class.is-blank]="!block.theme" (click)="ui.themeEdit.set(block.month)"
                        [attr.aria-label]="block.theme ? 'Edit ' + block.name + ' theme: ' + block.theme : 'Add a theme for ' + block.name">
                  @if (block.theme) { <span>{{ block.theme }}</span><i class="pi pi-pencil" aria-hidden="true"></i> }
                  @else { <i class="pi pi-plus" aria-hidden="true"></i><span>Theme</span> }
                </button>
              }
              @if (block.empty && !block.theme) {
                <span class="pl-pill pl-pill--muted">Unplanned</span>
              } @else if (block.empty) {
                <span class="pl-month__counts">No films yet</span>
              } @else {
                <span class="pl-month__counts">{{ block.planned }} planned · {{ block.completed }} done</span>
                <pl-progress class="pl-month__progress" [p]="block.progress" />
              }
              <span class="pl-month__actions">
                @if (ui.selecting() && !block.empty) {
                  <button type="button" class="pl-icon-btn" (click)="selectMonth(block)" title="Select all in this month" aria-label="Select all in this month"><i class="pi pi-check-square"></i></button>
                }
                <button type="button" class="pl-icon-btn" (click)="ui.openAdd({ month: block.month })" title="Add films" aria-label="Add films to {{ block.name }}"><i class="pi pi-plus"></i></button>
                @if (block.month) {
                  <button type="button" class="pl-icon-btn" (click)="ui.openCalendar(block.month)" title="Open calendar" aria-label="Open {{ block.name }} calendar"><i class="pi pi-calendar"></i></button>
                }
                <button type="button" class="pl-icon-btn" (click)="monthMenu($event, block)" aria-label="More options"><i class="pi pi-ellipsis-h"></i></button>
              </span>
            </header>

            <div class="pl-month__body"
                 [class.is-hidden]="block.collapsed"
                 cdkDropList
                 [id]="'m-' + block.index"
                 [cdkDropListData]="block.rows"
                 [cdkDropListDisabled]="!canDrag()"
                 (cdkDropListDropped)="drop($event)">
              @for (row of block.rows; track row.key) {
                @switch (row.kind) {
                  @case ('group') {
                    <div class="pl-group-head" cdkDrag [cdkDragData]="row" [cdkDragDisabled]="!canDrag()">
                      <div class="pl-drag-placeholder" *cdkDragPlaceholder></div>
                      @if (canDrag()) { <span class="pl-row__handle" cdkDragHandle aria-label="Drag plan"><i class="pi pi-bars"></i></span> }
                      <button type="button" class="pl-group-head__toggle" (click)="ui.toggleGroup(row.group.id, block.month)" [attr.aria-expanded]="!row.collapsed">
                        <i class="pi" [class.pi-chevron-down]="!row.collapsed" [class.pi-chevron-right]="row.collapsed"></i>
                      </button>
                      <i class="pi {{ typeIcon(row.group.planType) }} pl-group-head__icon"></i>
                      <button type="button" class="pl-group-head__main" (click)="ui.toggleGroup(row.group.id, block.month)">
                        <span class="pl-group-head__name">{{ row.group.name }}</span>
                        <span class="pl-group-head__meta">
                          {{ row.count }} {{ row.count === 1 ? 'film' : 'films' }}
                          @if (row.otherMonths) { · plus {{ row.otherMonths }} in other months }
                          @if (typeLabel(row.group.planType); as t) { · {{ t }} }
                        </span>
                        @if (row.group.description) { <span class="pl-group-head__desc">{{ row.group.description }}</span> }
                      </button>
                      <pl-progress class="pl-group-head__progress" [p]="row.progress" />
                      <button type="button" class="pl-icon-btn" (click)="groupMenu($event, row.group, block.month)" aria-label="Plan options"><i class="pi pi-ellipsis-h"></i></button>
                    </div>
                  }
                  @case ('entry') {
                    <div class="pl-drag-row" cdkDrag [cdkDragData]="row" [cdkDragDisabled]="!canDrag()">
                      <div class="pl-drag-placeholder" *cdkDragPlaceholder></div>
                      <pl-entry-row [entry]="row.entry" [draggable]="canDrag()" [inGroup]="!!row.group" [showPoster]="ui.showPosters()" />
                    </div>
                  }
                  @case ('end') {
                    <div class="pl-group-end" cdkDrag [cdkDragData]="row" [cdkDragDisabled]="true">
                      <button type="button" class="pl-link-btn" (click)="ui.openAdd({ month: block.month, groupId: row.group.id })"><i class="pi pi-plus"></i>Add to {{ row.group.name }}</button>
                    </div>
                  }
                }
              }
              @if (block.rows.length === 0) {
                <div class="pl-month__empty">
                  @if (block.empty) {
                    {{ block.theme ? 'No films for this theme yet.' : 'No theme or films yet.' }}
                    <button type="button" class="pl-link-btn" (click)="ui.openAdd({ month: block.month })">Add films</button>
                    @if (block.month && !block.theme && store.themesAvailable()) {
                      · <button type="button" class="pl-link-btn" (click)="ui.themeEdit.set(block.month)">add a theme</button>
                    }
                    · <button type="button" class="pl-link-btn" (click)="ui.groupEdit.set({ id: null, preset: { homeMonth: block.month } })">create a plan</button>
                  } @else {
                    No films match your filters.
                  }
                </div>
              }
            </div>
          </section>
        }
      }
    </div>
  `,
})
export class PlanListComponent {
  public readonly store = inject(PlanStore);
  public readonly ui = inject(PlanUi);
  private readonly menu = inject(PlanMenu);

  public readonly canDrag = computed(() => !this.ui.touch && this.ui.sort() === 'manual' && !this.ui.filtersActive() && !this.ui.selecting());

  public readonly blocks = computed<MonthBlock[]>(() => {
    const entries = this.store.entries();
    const groups = this.store.groups();
    const groupMap = this.store.groupById();
    const sort = this.ui.sort();
    const filtering = this.ui.filtersActive();
    const collapsedMonths = this.ui.collapsedMonths();
    this.store.months();
    this.ui.collapsedGroups();
    const out: MonthBlock[] = [];

    const cmpEntries = (a: PlanEntry, b: PlanEntry) => compareEntries(a, b, sort);

    for (let index = 1; index <= 13; index++) {
      const i = index === 13 ? 0 : index;
      const month = i === 0 ? null : i;
      const inMonth = entries.filter(e => e.month === month);
      const segGroupIds = new Set<number>([
        ...groups.filter(g => g.homeMonth === month).map(g => g.id),
        ...inMonth.filter(e => e.groupId != null && groupMap.has(e.groupId)).map(e => e.groupId as number),
      ]);

      type Top = { sortKey: number; title: string; date: string; release: string; status: number; rows: Row[] };
      const tops: Top[] = [];

      for (const e of inMonth.filter(x => x.groupId == null || !groupMap.has(x.groupId))) {
        if (filtering && !this.ui.matches(e, null)) continue;
        tops.push({
          sortKey: e.sortOrder, title: e.title.toLowerCase(), date: e.viewDate ?? '9999', release: String(e.releaseYear ?? 9999),
          status: e.status === 'planned' ? 0 : 1, rows: [{ kind: 'entry', key: `e${e.id}`, entry: e, group: null }],
        });
      }

      for (const gid of segGroupIds) {
        const g = groupMap.get(gid)!;
        const films = inMonth.filter(e => e.groupId === gid).sort(cmpEntries);
        const visible = filtering ? films.filter(e => this.ui.matches(e, g)) : films;
        const nameHit = filtering && !!this.ui.search().trim() && g.name.toLowerCase().includes(this.ui.search().trim().toLowerCase());
        if (filtering && !visible.length && !nameHit) continue;
        const allInGroup = entries.filter(e => e.groupId === gid);
        const collapsed = this.ui.isGroupCollapsed(gid, month);
        const rows: Row[] = [{
          kind: 'group', key: `g${gid}-${i}`, group: g, progress: progressOf(films), count: films.length, collapsed,
          otherMonths: allInGroup.length - films.length,
        }];
        if (!collapsed) {
          for (const e of (nameHit && !visible.length ? films : visible)) rows.push({ kind: 'entry', key: `e${e.id}`, entry: e, group: g });
          rows.push({ kind: 'end', key: `end${gid}-${i}`, group: g });
        }
        const dates = films.map(f => f.viewDate).filter((d): d is string => !!d).sort();
        tops.push({
          sortKey: g.sortOrder, title: g.name.toLowerCase(), date: dates[0] ?? '9999',
          release: String(Math.min(...films.map(f => f.releaseYear ?? 9999), 9999)),
          status: films.every(f => f.status !== 'planned') && films.length ? 1 : 0, rows,
        });
      }

      tops.sort((a, b) => {
        switch (sort) {
          case 'alpha': return a.title.localeCompare(b.title);
          case 'date': return a.date.localeCompare(b.date) || a.sortKey - b.sortKey;
          case 'release': return a.release.localeCompare(b.release) || a.sortKey - b.sortKey;
          case 'status': return a.status - b.status || a.sortKey - b.sortKey;
          default: return a.sortKey - b.sortKey;
        }
      });

      const progress = progressOf(inMonth);
      out.push({
        index: i, month, name: month ? MONTHS[month - 1] : 'Unscheduled this year',
        rows: tops.flatMap(t => t.rows), progress,
        planned: progress.total, completed: progress.watched + progress.skipped,
        empty: inMonth.length === 0 && !groups.some(g => g.homeMonth === month),
        hiddenByFilter: filtering && tops.length === 0,
        collapsed: collapsedMonths.has(i),
        theme: month ? this.store.monthInfo(month)?.theme ?? null : null,
      });
    }
    return out;
  });

  public typeIcon(t: string | null) { return planTypeIcon(t); }
  public typeLabel(t: string | null) { return planTypeLabel(t); }

  public selectMonth(block: MonthBlock) {
    const ids = block.rows.filter((r): r is Extract<Row, { kind: 'entry' }> => r.kind === 'entry').map(r => r.entry.id);
    const all = ids.every(id => this.ui.selected().has(id));
    this.ui.selectMany(ids, !all);
  }

  public monthMenu(event: Event, block: MonthBlock) {
    const items: MenuItem[] = [
      { label: 'Add films', icon: 'pi-plus', run: () => this.ui.openAdd({ month: block.month }) },
      { label: 'Create a plan here', icon: 'pi-folder-plus', run: () => this.ui.groupEdit.set({ id: null, preset: { homeMonth: block.month } }) },
    ];
    if (block.month && this.store.themesAvailable()) {
      items.unshift({ label: block.theme ? 'Edit theme' : 'Add a theme', icon: 'pi-tag', run: () => this.ui.themeEdit.set(block.month) });
    }
    if (block.month) {
      items.push({ label: 'Open calendar', icon: 'pi-calendar', run: () => this.ui.openCalendar(block.month as number) });
      items.push({
        label: block.month === 12 ? 'Move unfinished to next January' : `Move unfinished to ${MONTHS[block.month]}`,
        icon: 'pi-arrow-down', separatorBefore: true, run: () => void this.store.moveUnfinishedOn(block.month as number),
      });
    }
    this.menu.open(event, items);
  }

  public groupMenu(event: Event, g: PlanGroup, month: number | null) {
    this.menu.open(event, groupMenuItems(g, month, this.store, this.ui));
  }

  // ── Drag and drop ──────────────────────────────────────────
  public drop(event: CdkDragDrop<Row[]>) {
    const dragged = event.item.data as Row;
    const toMonth = monthOfList(event.container.id);
    const fromMonth = monthOfList(event.previousContainer.id);
    if (event.container === event.previousContainer && event.previousIndex === event.currentIndex) return;

    // Rebuild the target list as it will look after the drop.
    const rows = event.container.data.slice();
    if (event.container === event.previousContainer) rows.splice(event.previousIndex, 1);
    rows.splice(event.currentIndex, 0, dragged);

    if (dragged.kind === 'group') {
      // A plan moves with its films, so leave them out when working out where it landed.
      const gid = dragged.group.id;
      const clean = rows.filter(r => r === dragged || r.kind === 'group' || (r.kind === 'end' ? r.group.id !== gid : r.group?.id !== gid));
      const { before, after } = topNeighbours(clean, clean.indexOf(dragged));
      const sortOrder = sortBetween(before, after);
      if (toMonth === fromMonth) {
        void this.store.updateGroup(gid, { sortOrder }, `Moved “${dragged.group.name}”`);
      } else {
        void this.store.moveGroupToMonth(gid, toMonth, false, fromMonth, sortOrder);
      }
      return;
    }
    if (dragged.kind !== 'entry') return;

    const idx = event.currentIndex;
    const prev = rows[idx - 1];
    const next = rows[idx + 1];
    const e = dragged.entry;
    let groupId: number | null = null;
    let sortOrder: number;

    if (prev && prev.kind === 'group' && !prev.collapsed) {
      groupId = prev.group.id;
      const first = next && next.kind === 'entry' && next.group?.id === groupId ? next.entry.sortOrder : null;
      sortOrder = first != null ? sortBetween(null, first) : this.store.endOfGroup(groupId);
    } else if (prev && prev.kind === 'entry' && prev.group) {
      groupId = prev.group.id;
      const nextSort = next && next.kind === 'entry' && next.group?.id === groupId ? next.entry.sortOrder : null;
      sortOrder = sortBetween(prev.entry.sortOrder, nextSort);
    } else {
      const { before, after } = topNeighbours(rows, idx);
      sortOrder = sortBetween(before, after);
    }

    const patch: Partial<PlanEntry> = { ...this.store.monthPatch(e, toMonth), groupId, sortOrder };
    const where = toMonth !== fromMonth ? ` to ${toMonth ? MONTHS[toMonth - 1] : 'Unscheduled'}` : '';
    void this.store.updateEntry(e.id, patch, `Moved ${e.title}${where}`);
  }
}

/** Sort keys of the top-level items (standalone films or whole plans) either side of a position. */
function topNeighbours(rows: Row[], idx: number): { before: number | null; after: number | null } {
  const groupIdOf = (r: Row): number | null => (r.kind === 'entry' ? r.group?.id ?? null : r.group.id);
  const keyOf = (r: Row): number => (r.kind === 'entry' && !r.group ? r.entry.sortOrder : (r as { group: PlanGroup }).group.sortOrder);
  const prev = rows[idx - 1];
  const before = prev ? keyOf(prev) : null;
  const prevGroup = prev ? groupIdOf(prev) : null;
  let after: number | null = null;
  for (let i = idx + 1; i < rows.length; i++) {
    const r = rows[i];
    // Skip the rest of a plan we landed inside (its films and its end row).
    if (r.kind !== 'group' && prevGroup != null && groupIdOf(r) === prevGroup) continue;
    after = keyOf(r);
    break;
  }
  return { before, after };
}

export function compareEntries(a: PlanEntry, b: PlanEntry, sort: string): number {
  switch (sort) {
    case 'alpha': return a.title.localeCompare(b.title);
    case 'date': return (a.viewDate ?? '9999').localeCompare(b.viewDate ?? '9999') || a.sortOrder - b.sortOrder;
    case 'release': return (a.releaseYear ?? 9999) - (b.releaseYear ?? 9999) || a.sortOrder - b.sortOrder;
    case 'status': return (a.status === 'planned' ? 0 : 1) - (b.status === 'planned' ? 0 : 1) || a.sortOrder - b.sortOrder;
    default: return a.sortOrder - b.sortOrder;
  }
}

/** The ⋯ menu for a plan. */
export function groupMenuItems(g: PlanGroup, month: number | null, store: PlanStore, ui: PlanUi): MenuItem[] {
  const films = store.entriesOfGroup(g.id);
  const spans = new Set(films.map(f => f.month)).size > 1;
  const items: MenuItem[] = [
    { label: 'Edit plan', icon: 'pi-pencil', run: () => ui.groupEdit.set({ id: g.id }) },
    { label: 'Add films to plan', icon: 'pi-plus', run: () => ui.openAdd({ month: month ?? g.homeMonth, groupId: g.id }) },
    { label: 'Auto-schedule…', icon: 'pi-calendar-plus', run: () => ui.scheduleOpen.set({ groupId: g.id }) },
    { label: spans ? 'Move this part to…' : 'Move plan to…', icon: 'pi-arrow-right-arrow-left', run: () => ui.moveOpen.set({ kind: 'group', id: g.id, fromMonth: month }) },
    { label: 'Copy to another year…', icon: 'pi-copy', run: () => ui.duplicateOpen.set(g.id) },
  ];
  if (films.some(f => f.status === 'planned')) {
    items.push({ label: 'Mark all as watched', icon: 'pi-check', run: () => void store.setStatus(films.filter(f => f.status === 'planned').map(f => f.id), 'watched') });
  }
  items.push({
    label: 'Delete plan…', icon: 'pi-trash', danger: true, separatorBefore: true,
    run: () => ui.confirm.set({
      title: `Delete “${g.name}”?`,
      message: films.length
        ? `This plan has ${films.length} ${films.length === 1 ? 'film' : 'films'}. Your Blu-ray collection and Film Diary are not affected either way.`
        : 'The plan is empty. Your Blu-ray collection and Film Diary are not affected.',
      actions: films.length
        ? [
          { label: 'Keep films as standalone', run: () => void store.deleteGroup(g.id, false) },
          { label: 'Remove films too', tone: 'danger', run: () => void store.deleteGroup(g.id, true) },
        ]
        : [{ label: 'Delete plan', tone: 'danger', run: () => void store.deleteGroup(g.id, false) }],
    }),
  });
  return items;
}
