import { Injectable } from '@angular/core';
import { AuthService } from '@auth0/auth0-angular';
import { CanActivate, Router, UrlTree } from '@angular/router';
import { filter, firstValueFrom } from 'rxjs';
import { ProfileService } from '../profile.service';

/** Sends people without a profile to profile setup — but only when we know for sure they have none. */
@Injectable({ providedIn: 'root' })
export class ProfileGuard implements CanActivate {
  constructor(
    private auth0: AuthService,
    private profileService: ProfileService,
    private router: Router
  ) {}

  public async canActivate(): Promise<boolean | UrlTree> {
    if (this.profileService.current()) return true;

    const user = await firstValueFrom(this.auth0.user$.pipe(filter((candidate): candidate is NonNullable<typeof candidate> => candidate != null)));
    if (!user.sub) return this.router.parseUrl('/');

    let profile;
    try {
      profile = await this.profileService.loadByAuth0IdStrict(user.sub);
    } catch (error) {
      // Couldn't check (usually an expired login). Never treat that as "no profile":
      // log in again and come back here.
      console.warn('Profile check failed; asking to log in again', error);
      void firstValueFrom(this.auth0.loginWithRedirect({ appState: { target: window.location.pathname } }));
      return false;
    }
    if (!profile) return this.router.parseUrl('/profile-setup');

    await this.profileService.syncContactEmail(user.sub, typeof user.email === 'string' ? user.email : null);
    return true;
  }
}

/** Keeps people who already have a profile away from the profile setup page. */
@Injectable({ providedIn: 'root' })
export class NoProfileGuard implements CanActivate {
  constructor(
    private auth0: AuthService,
    private profileService: ProfileService,
    private router: Router
  ) {}

  public async canActivate(): Promise<boolean | UrlTree> {
    if (this.profileService.current()) return this.router.parseUrl('/bluray');
    const user = await firstValueFrom(this.auth0.user$.pipe(filter((candidate): candidate is NonNullable<typeof candidate> => candidate != null)));
    if (!user.sub) return this.router.parseUrl('/');
    try {
      const profile = await this.profileService.loadByAuth0IdStrict(user.sub);
      return profile ? this.router.parseUrl('/bluray') : true;
    } catch {
      void firstValueFrom(this.auth0.loginWithRedirect({ appState: { target: '/bluray' } }));
      return false;
    }
  }
}
