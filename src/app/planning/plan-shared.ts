import { CdkDragHandle } from '@angular/cdk/drag-drop';
import { Component, Injectable, computed, inject, input, output, signal } from '@angular/core';
import { PlanEntry, Progress, formatDate, posterUrl, releaseKindLabel, releaseStatusLabel } from './plan-model';
import { PlanStore } from './plan-store.service';
import { PlanUi } from './plan-ui.service';

export interface MenuItem {
  label: string;
  icon: string;
  run: () => void;
  danger?: boolean;
  separatorBefore?: boolean;
}

/** One pop-up menu for the whole planner (opened from any ⋯ button). */
@Injectable({ providedIn: 'root' })
export class PlanMenu {
  public readonly state = signal<{ x: number; y: number; items: MenuItem[] } | null>(null);

  public open(event: Event, items: MenuItem[]) {
    event.stopPropagation();
    const el = event.currentTarget as HTMLElement;
    const r = el.getBoundingClientRect();
    const width = 220;
    const x = Math.max(8, Math.min(r.right - width, window.innerWidth - width - 8));
    const estimated = items.length * 38 + 12;
    const below = r.bottom + 4;
    const y = below + estimated > window.innerHeight - 8 ? Math.max(8, r.top - estimated - 4) : below;
    this.state.set({ x, y, items });
  }

  public close() { this.state.set(null); }
}

@Component({
  selector: 'pl-menu-host',
  standalone: true,
  template: `
    @if (menu.state(); as m) {
      <div class="pl-menu-backdrop" (click)="menu.close()" (contextmenu)="$event.preventDefault(); menu.close()"></div>
      <div class="pl-menu" role="menu" [style.left.px]="m.x" [style.top.px]="m.y">
        @for (item of m.items; track item.label) {
          @if (item.separatorBefore) { <div class="pl-menu__sep"></div> }
          <button type="button" role="menuitem" class="pl-menu__item" [class.is-danger]="item.danger" (click)="pick(item)">
            <i class="pi {{ item.icon }}"></i><span>{{ item.label }}</span>
          </button>
        }
      </div>
    }
  `,
})
export class PlanMenuHostComponent {
  public readonly menu = inject(PlanMenu);
  public pick(item: MenuItem) {
    this.menu.close();
    item.run();
  }
}

@Component({
  selector: 'pl-progress',
  standalone: true,
  template: `
    <div class="pl-progress" [class.pl-progress--thin]="thin()" [attr.title]="title()">
      <div class="pl-progress__bar"><span [style.width.%]="p().pct"></span></div>
      @if (!thin()) { <span class="pl-progress__label">{{ p().watched + p().skipped }}/{{ p().total }}</span> }
    </div>
  `,
})
export class PlanProgressComponent {
  public readonly p = input.required<Progress>();
  public readonly thin = input(false);
  public readonly title = computed(() => {
    const p = this.p();
    return `${p.watched} watched${p.skipped ? `, ${p.skipped} skipped` : ''} of ${p.total}`;
  });
}

/** Builds the ⋯ menu for a planned viewing (shared by every view). */
export function entryMenuItems(e: PlanEntry, store: PlanStore, ui: PlanUi): MenuItem[] {
  const items: MenuItem[] = [
    { label: 'Planning details', icon: 'pi-pencil', run: () => ui.entryOpen.set(e.id) },
    { label: 'Move to…', icon: 'pi-arrow-right-arrow-left', run: () => ui.moveOpen.set({ kind: 'entries', ids: [e.id] }) },
  ];
  if (e.status !== 'watched') items.push({ label: 'Mark as watched', icon: 'pi-check', run: () => void store.setStatus([e.id], 'watched') });
  if (e.status !== 'planned') items.push({ label: 'Mark as planned', icon: 'pi-circle', run: () => void store.setStatus([e.id], 'planned') });
  if (e.status !== 'skipped') items.push({ label: 'Mark as skipped', icon: 'pi-forward', run: () => void store.setStatus([e.id], 'skipped') });
  if (e.viewDate) items.push({ label: 'Clear viewing date', icon: 'pi-calendar-times', run: () => void store.updateEntry(e.id, { viewDate: null }, `Cleared the date for ${e.title}`) });
  items.push({
    label: 'Remove from plan', icon: 'pi-trash', danger: true, separatorBefore: true,
    run: () => void store.removeEntries([e.id], `Removed ${e.title} from the planner`),
  });
  return items;
}

@Component({
  selector: 'pl-entry-row',
  standalone: true,
  imports: [CdkDragHandle],
  template: `
    <div class="pl-row" [class.is-done]="entry().status !== 'planned'" [class.is-skipped]="entry().status === 'skipped'"
         [class.in-group]="inGroup()" [class.is-selected]="ui.selected().has(entry().id)">
      @if (ui.selecting()) {
        <label class="pl-row__select" (click)="$event.stopPropagation()">
          <input type="checkbox" [checked]="ui.selected().has(entry().id)" (change)="ui.toggleSelected(entry().id)" [attr.aria-label]="'Select ' + entry().title" />
        </label>
      }
      @if (draggable()) {
        <span class="pl-row__handle" cdkDragHandle aria-label="Drag to move"><i class="pi pi-bars"></i></span>
      }
      <button type="button" class="pl-check" [class.is-on]="entry().status === 'watched'" [class.is-skip]="entry().status === 'skipped'"
              (click)="toggleDone($event)" [attr.aria-label]="entry().status === 'watched' ? 'Mark as not watched' : 'Mark as watched'"
              [attr.title]="entry().status === 'skipped' ? 'Skipped' : entry().status === 'watched' ? 'Watched ' + fmt(entry().watchedDate) : 'Mark as watched'">
        @if (entry().status === 'watched') { <i class="pi pi-check"></i> }
        @if (entry().status === 'skipped') { <i class="pi pi-minus"></i> }
      </button>
      @if (showPoster()) {
        <span class="pl-row__poster">
          @if (poster(); as src) { <img [src]="src" alt="" loading="lazy" /> } @else { <i class="pi pi-video"></i> }
        </span>
      }
      <button type="button" class="pl-row__main" (click)="ui.entryOpen.set(entry().id)">
        <span class="pl-row__title">
          {{ entry().title }}
          @if (entry().releaseYear) { <span class="pl-row__year">{{ entry().releaseYear }}</span> }
        </span>
        <span class="pl-row__meta">
          @if (entry().viewDate) {
            <span class="pl-meta pl-meta--date"><i class="pi pi-calendar"></i>{{ fmtDay(entry().viewDate) }}</span>
          } @else {
            <span class="pl-meta pl-meta--muted">Date unassigned</span>
          }
          @if (entry().viewingType === 'cinema') { <span class="pl-meta pl-meta--cinema"><i class="pi pi-ticket"></i>Cinema</span> }
          @if (entry().isNewRelease) {
            <span class="pl-badge pl-badge--new" [attr.title]="releaseTitle()">New release</span>
            @if (entry().releaseDate) {
              <span class="pl-meta" [attr.title]="releaseTitle()">{{ kind() }} {{ fmt(entry().releaseDate) }}
                @if (entry().releaseStatus !== 'confirmed') { <em class="pl-provisional">({{ status().toLowerCase() }})</em> }
              </span>
            } @else {
              <span class="pl-meta pl-meta--muted">Release date unknown</span>
            }
          }
          @if (entry().status === 'skipped') { <span class="pl-meta pl-meta--muted">Skipped</span> }
          @if (entry().status === 'watched' && entry().watchedDate) { <span class="pl-meta pl-meta--done">Watched {{ fmt(entry().watchedDate) }}</span> }
          @if (entry().notes) { <span class="pl-meta pl-meta--muted" [attr.title]="entry().notes"><i class="pi pi-comment"></i></span> }
        </span>
      </button>
      <button type="button" class="pl-icon-btn" (click)="openMenu($event)" aria-label="More options"><i class="pi pi-ellipsis-h"></i></button>
    </div>
  `,
})
export class PlanEntryRowComponent {
  public readonly entry = input.required<PlanEntry>();
  public readonly draggable = input(false);
  public readonly inGroup = input(false);
  public readonly showPoster = input(true);
  public readonly changed = output<void>();

  public readonly ui = inject(PlanUi);
  private readonly store = inject(PlanStore);
  private readonly menu = inject(PlanMenu);

  public readonly poster = computed(() => posterUrl(this.entry().posterPath, 'w92'));
  public readonly kind = computed(() => releaseKindLabel(this.entry().releaseKind));
  public readonly status = computed(() => releaseStatusLabel(this.entry().releaseStatus));
  public readonly releaseTitle = computed(() => {
    const e = this.entry();
    return e.releaseDate ? `${this.kind()} ${formatDate(e.releaseDate, { year: true })} · ${this.status()}` : 'Release date unknown';
  });

  public fmt(d: string | null) { return formatDate(d, { year: false }); }
  public fmtDay(d: string | null) { return formatDate(d, { weekday: true }); }

  public toggleDone(event: Event) {
    event.stopPropagation();
    const e = this.entry();
    void this.store.setStatus([e.id], e.status === 'planned' ? 'watched' : 'planned');
  }

  public openMenu(event: Event) {
    this.menu.open(event, entryMenuItems(this.entry(), this.store, this.ui));
  }
}
