import { ApplicationConfig, provideBrowserGlobalErrorListeners } from '@angular/core';
import { provideRouter, withComponentInputBinding } from '@angular/router';
import { provideAnimations } from '@angular/platform-browser/animations';
import { provideAuth0 } from '@auth0/auth0-angular';
import Aura from '@primeuix/themes/aura';
import { ConfirmationService } from 'primeng/api';
import { providePrimeNG } from 'primeng/config';
import { CollectionComponent } from './collection/collection';
import { ProfileSetupComponent } from './profile-setup/profile-setup';
import { NoProfileGuard, ProfileGuard } from './guards/profile.guard';
import { SessionGuard } from './guards/session.guard';
import { HomeComponent } from './home/home';
import { COLLECTION_DEFINITIONS } from './collection-types';
import { DiaryShellComponent } from './film-diary/diary-shell';
import { DiaryLogComponent } from './film-diary/diary-log';
import { DiaryBrowseComponent } from './film-diary/diary-browse';
import { DiaryCollectionsComponent } from './film-diary/diary-collections';
import { DiaryStatsComponent } from './film-diary/diary-stats';
import { DiaryFilmComponent } from './film-diary/diary-film';

const collectionGuards = [SessionGuard, ProfileGuard];
const ownCollectionRoutes = COLLECTION_DEFINITIONS.map((definition) => ({
  path: definition.path,
  component: CollectionComponent,
  canActivate: collectionGuards,
  data: { collectionType: definition.type }
}));

const wishlistRoutes = COLLECTION_DEFINITIONS.map((definition) => ({
  path: `${definition.path}-wishlist`,
  component: CollectionComponent,
  canActivate: collectionGuards,
  data: { collectionType: definition.type, isWishlist: true }
}));

export const appConfig: ApplicationConfig = {
  providers: [
    provideBrowserGlobalErrorListeners(),
    provideAnimations(),
    provideAuth0({
      domain: 'dev-mmtohk0lfhr8tyuc.us.auth0.com',
      clientId: 'tYgU7fx1zmh5KHfCXFkTgD6no5fb3KC5',
      authorizationParams: { redirect_uri: document.baseURI },
      // Keep people signed in between visits (including the iPhone home-screen app,
      // where Safari blocks the cookie-based silent login): store the session on the
      // device and renew it with rotating refresh tokens.
      cacheLocation: 'localstorage',
      useRefreshTokens: true,
      useRefreshTokensFallback: false
    }),
    ConfirmationService,
    providePrimeNG({
      ripple: true,
      theme: { preset: Aura, options: { darkModeSelector: '.app-dark', cssLayer: false } }
    }),
    provideRouter([
      { path: '', pathMatch: 'full', component: HomeComponent, canActivate: collectionGuards },

      { path: 'lists', loadComponent: () => import('./lists/lists-page').then(m => m.ListsPageComponent), canActivate: collectionGuards, title: 'Letterboxd Lists' },

      { path: 'planning', loadComponent: () => import('./planning/planning-page').then(m => m.PlanningPageComponent), canActivate: collectionGuards, title: 'Planning' },

      { path: 'profile-setup', component: ProfileSetupComponent, canActivate: [SessionGuard, NoProfileGuard] },

      {
        path: 'diary',
        component: DiaryShellComponent,
        canActivate: collectionGuards,
        children: [
          { path: '', component: DiaryLogComponent, title: 'Film Diary' },
          { path: 'browse', component: DiaryBrowseComponent, title: 'Browse · Film Diary' },
          { path: 'collections', component: DiaryCollectionsComponent, title: 'Collections · Film Diary' },
          { path: 'collections/:flag', component: DiaryCollectionsComponent, title: 'Collections · Film Diary' },
          { path: 'stats', component: DiaryStatsComponent, title: 'Stats · Film Diary' },
          { path: 'wrapped', loadComponent: () => import('./film-diary/diary-wrapped').then(m => m.DiaryWrappedComponent), title: 'Wrapped · Film Diary' },
          { path: 'film/:id', component: DiaryFilmComponent, title: 'Film · Film Diary' },
        ],
      },

      ...ownCollectionRoutes,
      ...wishlistRoutes,

      { path: '**', redirectTo: '' }
    ], withComponentInputBinding())
  ]
};
