import { Component, OnDestroy, OnInit, computed, inject, signal } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { NavigationEnd, Router, RouterLink } from '@angular/router';
import { AuthService } from '@auth0/auth0-angular';
import { filter, map } from 'rxjs';

type Section = 'home' | 'collection' | 'diary' | 'planning' | 'lists' | null;

interface NavItem { key: Exclude<Section, null>; label: string; icon: string; link: string }

export const SITE_SECTIONS: NavItem[] = [
  { key: 'home', label: 'Home', icon: 'pi-home', link: '/' },
  { key: 'collection', label: 'Collection', icon: 'pi-video', link: '/bluray' },
  { key: 'diary', label: 'Film Diary', icon: 'pi-book', link: '/diary' },
  { key: 'planning', label: 'Planning', icon: 'pi-calendar', link: '/planning' },
  { key: 'lists', label: 'Lists', icon: 'pi-list', link: '/lists' },
];

function sectionOf(url: string): Section {
  const path = url.split(/[?#]/)[0];
  if (path === '/' || path === '') return 'home';
  if (path.startsWith('/diary')) return 'diary';
  if (path.startsWith('/planning')) return 'planning';
  if (path.startsWith('/lists')) return 'lists';
  if (path.startsWith('/bluray')) return 'collection';
  return null;
}

/** The same top-level navigation on every main page; a bottom bar on phones. */
@Component({
  selector: 'app-site-nav',
  standalone: true,
  imports: [RouterLink],
  styleUrl: './site-nav.scss',
  template: `
    <header class="sn-top">
      <div class="sn-top__inner">
        <a class="sn-brand" routerLink="/" aria-label="MyCollection home">
          <img src="favicon-32.png" alt="" width="22" height="22" />
          <span>MyCollection</span>
        </a>
        <nav class="sn-links" aria-label="Main">
          @for (item of items; track item.key) {
            <a class="sn-link" [routerLink]="item.link" [class.is-active]="section() === item.key"
               [attr.aria-current]="section() === item.key ? 'page' : null">
              <i class="pi {{ item.icon }}" aria-hidden="true"></i><span>{{ item.label }}</span>
            </a>
          }
        </nav>
        <div class="sn-account">
          <button type="button" class="sn-account__btn" (click)="menuOpen.set(!menuOpen())" [attr.aria-expanded]="menuOpen()" aria-label="Account">
            <i class="pi pi-user" aria-hidden="true"></i>
          </button>
          @if (menuOpen()) {
            <div class="sn-account__backdrop" (click)="menuOpen.set(false)"></div>
            <div class="sn-account__menu" role="menu">
              @if (who(); as w) { <p class="sn-account__who"><span>Signed in</span>{{ w }}</p> }
              <button type="button" role="menuitem" class="sn-account__item" (click)="logOut()"><i class="pi pi-sign-out" aria-hidden="true"></i>Log out</button>
            </div>
          }
        </div>
      </div>
    </header>

    <nav class="sn-bottom" aria-label="Main">
      @for (item of items; track item.key) {
        <a class="sn-tab" [routerLink]="item.link" [class.is-active]="section() === item.key"
           [attr.aria-current]="section() === item.key ? 'page' : null">
          <i class="pi {{ item.icon }}" aria-hidden="true"></i><span>{{ item.label === 'Film Diary' ? 'Diary' : item.label }}</span>
        </a>
      }
    </nav>
  `,
})
export class SiteNavComponent implements OnInit, OnDestroy {
  private readonly router = inject(Router);
  private readonly auth = inject(AuthService);
  public readonly items = SITE_SECTIONS;
  public readonly menuOpen = signal(false);

  private readonly url = toSignal(
    this.router.events.pipe(filter((e): e is NavigationEnd => e instanceof NavigationEnd), map(e => e.urlAfterRedirects)),
    { initialValue: this.router.url },
  );
  public readonly section = computed(() => sectionOf(this.url()));
  public readonly who = toSignal(this.auth.user$.pipe(map(u => u?.email ?? u?.name ?? u?.nickname ?? null)), { initialValue: null });

  public ngOnInit() { document.body.classList.add('has-site-nav'); }
  public ngOnDestroy() { document.body.classList.remove('has-site-nav'); }

  public logOut() {
    this.menuOpen.set(false);
    void this.auth.logout({ logoutParams: { returnTo: document.baseURI } });
  }
}
