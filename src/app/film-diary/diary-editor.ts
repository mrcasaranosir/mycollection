import { Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router } from '@angular/router';
import { DiaryStore } from './diary-store.service';
import { DIARY_FLAGS, DiaryFilm, DiaryFilmDraft, todayIso } from './diary-model';

/** Add or edit a diary entry. Shown by the diary shell whenever store.editing() is set. */
@Component({
  selector: 'fd-editor',
  standalone: true,
  imports: [FormsModule],
  template: `
    <div class="fd-modal-backdrop" (click)="close()">
      <div class="fd-modal" role="dialog" aria-modal="true" [attr.aria-label]="isNew() ? 'Log a film' : 'Edit entry'" (click)="$event.stopPropagation()">
        <header class="fd-modal__head">
          <h2>{{ isNew() ? 'Log a film' : 'Edit entry' }}</h2>
          <button class="fd-icon-btn" (click)="close()" aria-label="Close"><i class="pi pi-times"></i></button>
        </header>

        <div class="fd-form">
          <label class="fd-field fd-field--wide">
            <span>Film title</span>
            <input type="text" [(ngModel)]="d.name" placeholder="e.g. The Thing" autocomplete="off" />
          </label>
          <label class="fd-field">
            <span>Watched on</span>
            <input type="date" [(ngModel)]="d.watchedDate" />
          </label>
          <label class="fd-field">
            <span>Release year</span>
            <input type="number" [(ngModel)]="d.year" placeholder="Filled in for you" min="1888" max="2100" />
          </label>
          <label class="fd-field fd-field--wide">
            <span>Director</span>
            <input type="text" [(ngModel)]="d.director" placeholder="Filled in for you if left blank" />
          </label>

          <div class="fd-field fd-field--wide">
            <span>Rating</span>
            <div class="fd-rate">
              @for (s of [1, 2, 3, 4, 5]; track s) {
                <span class="fd-rate__star">
                  <i class="pi" [class.pi-star-fill]="(d.rating ?? 0) >= s - 0.5" [class.pi-star]="(d.rating ?? 0) < s - 0.5"
                     [class.fd-star--half]="d.rating === s - 0.5"></i>
                  <button type="button" class="fd-rate__half fd-rate__half--l" (click)="d.rating = s - 0.5" [attr.aria-label]="(s - 0.5) + ' stars'"></button>
                  <button type="button" class="fd-rate__half fd-rate__half--r" (click)="d.rating = s" [attr.aria-label]="s + ' stars'"></button>
                </span>
              }
              <span class="fd-rate__val">{{ d.rating ? d.rating.toFixed(1) : 'Not rated' }}</span>
              @if (d.rating) { <button type="button" class="fd-link-btn" (click)="d.rating = null">Clear</button> }
            </div>
          </div>

          <label class="fd-switch fd-field--wide">
            <input type="checkbox" [(ngModel)]="d.rewatch" />
            <span class="fd-switch__track"></span>
            <span>Rewatch</span>
          </label>

          <label class="fd-field fd-field--wide">
            <span>Tags <small>(comma-separated, e.g. with soph, netflix)</small></span>
            <input type="text" [(ngModel)]="tagText" placeholder="with soph, odeon luxe mbr, 2026 cinema trip" autocomplete="off" />
          </label>
          @if (tagSuggestions().length) {
            <div class="fd-chips fd-field--wide fd-suggest">
              @for (t of tagSuggestions(); track t) {
                <button type="button" class="fd-chip" (click)="addTag(t)">+ {{ t }}</button>
              }
            </div>
          }

          <div class="fd-field fd-field--wide">
            <span>Categories</span>
            <div class="fd-chips">
              @for (f of flags; track f.key) {
                <button type="button" class="fd-chip" [class.is-on]="d.flags.includes(f.key)" (click)="toggleFlag(f.key)">{{ f.label }}</button>
              }
            </div>
          </div>
          @if (d.flags.includes('Foreign Language')) {
            <label class="fd-field fd-field--wide">
              <span>Which language?</span>
              <input type="text" [(ngModel)]="d.foreignLanguage" placeholder="e.g. Korean" />
            </label>
          }

          <label class="fd-field fd-field--wide">
            <span>Notes / review</span>
            <textarea rows="4" [(ngModel)]="d.notes" placeholder="What did you think?"></textarea>
          </label>
        </div>

        @if (error()) { <div class="fd-error">{{ error() }}</div> }

        <footer class="fd-modal__foot">
          <span class="fd-sub">Poster, director and year are looked up for you when you save.</span>
          <button class="fd-btn fd-btn--ghost" (click)="close()">Cancel</button>
          <button class="fd-btn fd-btn--primary" [disabled]="saving()" (click)="save()">
            {{ saving() ? 'Saving…' : (isNew() ? 'Log film' : 'Save changes') }}
          </button>
        </footer>
      </div>
    </div>
  `,
})
export class DiaryEditorComponent {
  private readonly store = inject(DiaryStore);
  private readonly router = inject(Router);
  public readonly flags = DIARY_FLAGS;
  public readonly saving = signal(false);
  public readonly error = signal('');

  private readonly original: DiaryFilm | null;
  public d: DiaryFilmDraft;
  public tagText = '';

  constructor() {
    const editing = this.store.editing();
    this.original = editing && editing !== 'new' ? editing : null;
    const defaults = this.store.newDefaults() ?? {};
    this.d = this.original
      ? { ...this.original, tags: [...this.original.tags], flags: [...this.original.flags] }
      : {
          watchedDate: todayIso(), name: '', year: null, director: null, rating: null, rewatch: false,
          tags: [], flags: [], foreignLanguage: null, notes: null, tmdbId: null, posterPath: null, runtime: null,
          ...defaults,
        };
    this.tagText = this.d.tags.join(', ');
  }

  public isNew() { return !this.original; }

  /** The most-used tags you haven't added yet, for one-tap entry. */
  public readonly tagSuggestions = computed(() => {
    const counts = new Map<string, number>();
    for (const f of this.store.films().slice(0, 400)) for (const t of f.tags) counts.set(t, (counts.get(t) ?? 0) + 1);
    return [...counts.entries()].sort((a, b) => b[1] - a[1]).map(([t]) => t).slice(0, 12);
  });

  public addTag(tag: string) {
    const current = this.parseTags();
    if (!current.some(t => t.toLowerCase() === tag.toLowerCase())) current.push(tag);
    this.tagText = current.join(', ');
  }

  public toggleFlag(key: string) {
    this.d.flags = this.d.flags.includes(key) ? this.d.flags.filter(k => k !== key) : [...this.d.flags, key];
  }

  public close() {
    if (!this.saving()) this.store.closeEditor();
  }

  public async save() {
    this.error.set('');
    const name = (this.d.name ?? '').trim();
    if (!name) { this.error.set('Please enter the film title.'); return; }
    if (!this.d.watchedDate) { this.error.set('Please choose the date you watched it.'); return; }
    const year = this.d.year ? Math.round(Number(this.d.year)) : null;
    if (year !== null && (year < 1888 || year > 2100)) { this.error.set('That release year doesn\'t look right.'); return; }

    const draft: DiaryFilmDraft = {
      ...this.d,
      name,
      year,
      tags: this.parseTags(),
      foreignLanguage: this.d.flags.includes('Foreign Language') ? this.d.foreignLanguage : null,
    };
    this.saving.set(true);
    const saved = this.original ? await this.store.update(this.original, draft) : await this.store.add(draft);
    this.saving.set(false);
    if (!saved) { this.error.set('That didn\'t save. Check your connection and try again.'); return; }
    this.store.closeEditor();
    void this.router.navigate(['/diary/film', saved.id]);
  }

  private parseTags(): string[] {
    const seen = new Set<string>();
    return this.tagText.split(',').map(t => t.trim()).filter(t => {
      const k = t.toLowerCase();
      if (!t || seen.has(k)) return false;
      seen.add(k);
      return true;
    });
  }
}
