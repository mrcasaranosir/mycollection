import { Component, computed, inject, input, signal } from '@angular/core';
import { Location } from '@angular/common';
import { Router, RouterLink } from '@angular/router';
import { DiaryStore } from './diary-store.service';
import { DIARY_FLAGS, formatDate, flagSlug } from './diary-model';
import { PosterComponent, StarsComponent } from './diary-ui';

@Component({
  selector: 'fd-film',
  standalone: true,
  imports: [RouterLink, StarsComponent, PosterComponent],
  template: `
    <nav class="fd-crumbs">
      <button class="fd-link-btn" (click)="back()"><i class="pi pi-arrow-left"></i> Back</button>
    </nav>

    @if (!store.loaded()) {
      <div class="fd-empty"><i class="pi pi-spin pi-spinner"></i><span>Loading…</span></div>
    } @else if (!film()) {
      <div class="fd-empty"><i class="pi pi-question-circle"></i><span>That diary entry wasn't found. It may have been deleted.</span></div>
    } @else {
      @if (film(); as f) {
        <article class="fd-film">
          <fd-poster class="fd-film__poster" [path]="f.posterPath" [title]="f.name" size="w500" [showTitle]="true" />

          <div class="fd-film__info">
            <h1 class="fd-film__title">{{ f.name }} @if (f.year) {<span class="fd-film__year">{{ f.year }}</span>}</h1>
            <div class="fd-film__rating">
              <fd-stars [rating]="f.rating" size="lg" [showNumber]="false" />
              @if (f.rating) { <span class="fd-film__rating-num">({{ f.rating.toFixed(1) }} / 5)</span> }
            </div>

            <ul class="fd-facts">
              <li><i class="pi pi-calendar"></i> Watched: {{ fmt(f.watchedDate) }}</li>
              <li><i class="pi pi-sync"></i> Viewing: #{{ viewingNumber() }} @if (f.rewatch) {<span class="fd-badge">Rewatch</span>}</li>
              @if (f.director) { <li><i class="pi pi-video"></i> Director: {{ f.director }}</li> }
              @if (f.runtime) { <li><i class="pi pi-clock"></i> {{ f.runtime }} min</li> }
              @if (f.foreignLanguage) { <li><i class="pi pi-globe"></i> {{ f.foreignLanguage }}</li> }
            </ul>

            @if (f.tags.length) {
              <div class="fd-chips">
                @for (t of f.tags; track t) { <span class="fd-chip fd-chip--static">{{ t }}</span> }
              </div>
            }

            <section class="fd-panel fd-review">
              <h2 class="fd-h3">My review</h2>
              <p>{{ f.notes || 'No notes for this viewing.' }}</p>
            </section>

            <div class="fd-film__actions">
              <button class="fd-btn fd-btn--primary" (click)="store.openEdit(f)"><i class="pi pi-pencil"></i> Edit</button>
              <button class="fd-btn fd-btn--ghost" (click)="logAgain()"><i class="pi pi-sync"></i> Log again</button>
              @if (f.tmdbId) {
                <a class="fd-btn fd-btn--ghost" [href]="'https://www.themoviedb.org/movie/' + f.tmdbId" target="_blank" rel="noopener"><i class="pi pi-external-link"></i> TMDb</a>
              }
              @if (confirmDelete()) {
                <span class="fd-confirm">Delete this entry?
                  <button class="fd-btn fd-btn--danger" [disabled]="deleting()" (click)="remove()">Delete</button>
                  <button class="fd-btn fd-btn--ghost" (click)="confirmDelete.set(false)">Cancel</button>
                </span>
              } @else {
                <button class="fd-btn fd-btn--ghost fd-btn--danger-text" (click)="confirmDelete.set(true)"><i class="pi pi-trash"></i> Delete</button>
              }
            </div>
          </div>
        </article>

        <section class="fd-flags">
          <h2 class="fd-h2"><i class="pi pi-flag"></i> Film flags ({{ f.flags.length }})</h2>
          <div class="fd-flag-grid">
            @for (fl of allFlags; track fl.key) {
              @if (f.flags.includes(fl.key)) {
                <a class="fd-flag is-yes" [routerLink]="['/diary/collections', slug(fl.key)]"><span>{{ fl.label }}</span><b>Yes</b></a>
              } @else {
                <div class="fd-flag"><span>{{ fl.label }}</span><b>No</b></div>
              }
            }
          </div>
        </section>

        @if (viewings().length > 1) {
          <section class="fd-panel fd-viewings">
            <h2 class="fd-h3">All viewings ({{ viewings().length }})</h2>
            @for (v of viewings(); track v.id; let i = $index) {
              <a class="fd-row" [class.is-current]="v.id === f.id" [routerLink]="['/diary/film', v.id]">
                <span class="fd-rank fd-rank--inline">#{{ i + 1 }}</span>
                <span class="fd-row__date"><i class="pi pi-calendar"></i>{{ fmt(v.watchedDate) }}</span>
                <fd-stars class="fd-row__stars" [rating]="v.rating" />
                <span class="fd-row__sub fd-row__grow">{{ v.notes }}</span>
              </a>
            }
          </section>
        }
      }
    }
  `,
})
export class DiaryFilmComponent {
  public readonly store = inject(DiaryStore);
  private readonly router = inject(Router);
  private readonly location = inject(Location);
  /** From the route: film/:id */
  public readonly id = input<string>('');
  public readonly allFlags = DIARY_FLAGS;
  public readonly confirmDelete = signal(false);
  public readonly deleting = signal(false);

  public readonly film = computed(() => this.store.byId(Number(this.id())));
  public readonly viewings = computed(() => {
    const f = this.film();
    return f ? this.store.viewingsOf(f) : [];
  });
  public readonly viewingNumber = computed(() => {
    const f = this.film();
    return f ? this.viewings().findIndex(v => v.id === f.id) + 1 : 1;
  });

  public logAgain() {
    const f = this.film();
    if (!f) return;
    this.store.openNew({
      name: f.name, year: f.year, director: f.director, rewatch: true, flags: [...f.flags],
      foreignLanguage: f.foreignLanguage, tmdbId: f.tmdbId, posterPath: f.posterPath, runtime: f.runtime, genres: f.genres,
    });
  }

  public async remove() {
    const f = this.film();
    if (!f) return;
    this.deleting.set(true);
    const ok = await this.store.remove(f);
    this.deleting.set(false);
    if (ok) void this.router.navigate(['/diary']);
  }

  public back() {
    if (window.history.length > 1) this.location.back();
    else void this.router.navigate(['/diary']);
  }

  public slug(key: string) { return flagSlug(key); }
  public fmt(iso: string) { return formatDate(iso, 'long'); }
}
