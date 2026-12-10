import { Component, input, signal } from '@angular/core';
import { posterUrl, starParts } from './diary-model';

/** Five stars with halves, plus the number. */
@Component({
  selector: 'fd-stars',
  standalone: true,
  template: `
    <span class="fd-stars" [class.fd-stars--lg]="size() === 'lg'" [attr.aria-label]="rating() ? rating() + ' out of 5' : 'Not rated'">
      @if (rating()) {
        @for (part of parts(); track $index) {
          <i class="pi" [class.pi-star-fill]="part !== 'empty'" [class.pi-star]="part === 'empty'" [class.fd-star--half]="part === 'half'"></i>
        }
        @if (showNumber()) { <span class="fd-stars__num">{{ rating()!.toFixed(1) }}</span> }
      } @else {
        <span class="fd-stars__none">Not rated</span>
      }
    </span>
  `,
})
export class StarsComponent {
  public readonly rating = input<number | null>(null);
  public readonly showNumber = input(true);
  public readonly size = input<'sm' | 'lg'>('sm');
  public parts() { return starParts(this.rating()); }
}

/** A poster image with a tidy placeholder when there is none. */
@Component({
  selector: 'fd-poster',
  standalone: true,
  template: `
    <div class="fd-poster" [class.fd-poster--empty]="!src() || failed()">
      @if (src() && !failed()) {
        <img [src]="src()" alt="" loading="lazy" decoding="async" (error)="failed.set(true)" />
      } @else {
        <i class="pi pi-image"></i>
        @if (showTitle()) { <span>{{ title() }}</span> }
      }
    </div>
  `,
})
export class PosterComponent {
  public readonly path = input<string | null>(null);
  public readonly title = input('');
  public readonly size = input<'w92' | 'w154' | 'w342' | 'w500'>('w154');
  public readonly showTitle = input(false);
  public readonly failed = signal(false);
  public src() { return posterUrl(this.path(), this.size()); }
}
