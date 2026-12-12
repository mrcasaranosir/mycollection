import { Component, ViewEncapsulation, inject } from '@angular/core';
import { Router, RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { DiaryStore } from './diary-store.service';
import { DiaryEditorComponent } from './diary-editor';

@Component({
  selector: 'fd-shell',
  standalone: true,
  imports: [RouterOutlet, RouterLink, RouterLinkActive, DiaryEditorComponent],
  encapsulation: ViewEncapsulation.None,
  styleUrl: './film-diary.scss',
  template: `
    <div class="fd">
      <aside class="fd-side">
        <a class="fd-brand" routerLink="/diary">
          <i class="pi pi-video"></i>
          <span>Film Diary</span>
        </a>
        <nav class="fd-nav" aria-label="Film Diary">
          <a routerLink="/diary" routerLinkActive="is-active" [routerLinkActiveOptions]="{ exact: true }"><i class="pi pi-calendar"></i><span>Diary</span></a>
          <a routerLink="/diary/browse" routerLinkActive="is-active"><i class="pi pi-search"></i><span>Browse</span></a>
          <a routerLink="/diary/collections" routerLinkActive="is-active"><i class="pi pi-bookmark"></i><span>Collections</span></a>
          <a routerLink="/diary/stats" routerLinkActive="is-active"><i class="pi pi-chart-bar"></i><span>Stats</span></a>
        </nav>
        <div class="fd-side__foot">
          <button class="fd-btn fd-btn--primary fd-side__add" (click)="store.openNew()"><i class="pi pi-plus"></i><span>Log a film</span></button>
          <button class="fd-link-btn" (click)="goTo('/planning')"><i class="pi pi-calendar"></i><span>Planning</span></button>
          <button class="fd-link-btn" (click)="goTo('/lists')"><i class="pi pi-list"></i><span>Letterboxd lists</span></button>
          <button class="fd-link-btn" (click)="backToBlurays()"><i class="pi pi-arrow-left"></i><span>Blu-ray collection</span></button>
        </div>
      </aside>

      <main class="fd-main">
        @if (store.error()) { <div class="fd-error">{{ store.error() }}</div> }
        <router-outlet />
      </main>

      <button class="fd-fab" (click)="store.openNew()" aria-label="Log a film"><i class="pi pi-plus"></i></button>

      @if (store.editing()) { <fd-editor /> }
    </div>
  `,
})
export class DiaryShellComponent {
  public readonly store = inject(DiaryStore);
  private readonly router = inject(Router);

  constructor() {
    void this.store.ensureLoaded();
  }

  public goTo(path: string) {
    void this.router.navigate([path]);
  }

  public backToBlurays() {
    void this.router.navigate(['/bluray']);
  }
}
