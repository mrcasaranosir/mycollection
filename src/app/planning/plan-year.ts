import { Component, computed, inject } from '@angular/core';
import { MONTHS, parseIso, posterUrl, todayIso } from './plan-model';
import { PlanStore } from './plan-store.service';
import { PlanUi } from './plan-ui.service';
import { PlanSuggestionsComponent } from './plan-suggest';

/** Calendar › Year at a glance: twelve months, each with its theme, one poster and a film count. */
@Component({
  selector: 'pl-year',
  standalone: true,
  imports: [PlanSuggestionsComponent],
  template: `
    <div class="pl-year-grid">
      @for (c of cards(); track c.month) {
        <article class="pl-ycard" [class.is-empty]="!c.count && !c.theme" [class.is-current]="c.current">
          <button type="button" class="pl-ycard__open" (click)="ui.openCalendar(c.month)"
                  [attr.aria-label]="c.name + (c.theme ? ', theme ' + c.theme : ', no theme') + ', ' + c.count + (c.count === 1 ? ' film' : ' films') + '. Open the monthly planner'">
            <span class="pl-ycard__poster">
              @if (c.poster; as src) { <img [src]="src" [alt]="''" loading="lazy" /> }
              @else { <span class="pl-ycard__initial" aria-hidden="true">{{ c.name.charAt(0) }}</span> }
            </span>
            <span class="pl-ycard__body">
              <span class="pl-ycard__month">{{ c.name }}</span>
              @if (c.theme) {
                <span class="pl-ycard__theme">{{ c.theme }}</span>
              } @else {
                <span class="pl-ycard__theme is-blank">{{ c.count ? 'No theme yet' : 'Nothing planned' }}</span>
              }
              <span class="pl-ycard__count">
                {{ c.count }} {{ c.count === 1 ? 'film' : 'films' }}
                @if (c.done) { · {{ c.done }} done }
              </span>
              @if (c.coverTitle) { <span class="pl-ycard__cover">{{ c.coverTitle }}</span> }
            </span>
          </button>
          @if (store.themesAvailable()) {
            <button type="button" class="pl-icon-btn pl-ycard__edit" (click)="ui.themeEdit.set(c.month)" [attr.aria-label]="'Edit ' + c.name + ' theme'" title="Edit theme">
              <i class="pi pi-pencil" aria-hidden="true"></i>
            </button>
          }
        </article>
      }
    </div>
    <pl-suggestions />
  `,
})
export class PlanYearComponent {
  public readonly store = inject(PlanStore);
  public readonly ui = inject(PlanUi);

  public readonly cards = computed(() => {
    const entries = this.store.entries();
    this.store.months();
    const t = parseIso(todayIso());
    return MONTHS.map((name, i) => {
      const month = i + 1;
      const films = entries.filter(e => e.month === month);
      const cover = this.store.coverFor(month);
      return {
        month, name,
        theme: this.store.monthInfo(month)?.theme ?? null,
        count: films.length,
        done: films.filter(f => f.status !== 'planned').length,
        poster: cover ? posterUrl(cover.posterPath, 'w154') : null,
        coverTitle: cover?.title ?? null,
        current: this.store.year() === t.y && month === t.m,
      };
    });
  });
}
