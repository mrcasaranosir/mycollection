import { Injectable, inject } from '@angular/core';
import { CanActivate, RouterStateSnapshot, ActivatedRouteSnapshot } from '@angular/router';
import { AuthService } from '@auth0/auth0-angular';
import { firstValueFrom, take } from 'rxjs';
import { SupabaseService } from '../supabase.service';

/**
 * Lets a page open only with a working Auth0 login.
 * Not signed in, or the saved login can no longer be renewed → straight to the Auth0 login page.
 */
@Injectable({ providedIn: 'root' })
export class SessionGuard implements CanActivate {
  private readonly auth = inject(AuthService);
  private readonly supabase = inject(SupabaseService);

  public async canActivate(_route: ActivatedRouteSnapshot, state: RouterStateSnapshot): Promise<boolean> {
    const signedIn = await firstValueFrom(this.auth.isAuthenticated$.pipe(take(1)));
    if (!signedIn) {
      void firstValueFrom(this.auth.loginWithRedirect({ appState: { target: state.url } }));
      return false;
    }
    // Signed in according to the saved login, but make sure it still works
    // (renews it, or sends the user to log in again).
    const token = await this.supabase.ensureFreshSession();
    return token !== null;
  }
}
