import { Injectable, inject } from '@angular/core';
import { AuthService } from '@auth0/auth0-angular';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { catchError, filter, firstValueFrom, map, of, take, timeout } from 'rxjs';

interface RuntimeConfig {
  supabaseUrl: string;
  supabaseKey: string;
  stateTable: string;
}

const DEFAULT_CONFIG: RuntimeConfig = {
  supabaseUrl: '',
  supabaseKey: '',
  stateTable: 'user_app_state',
};

/**
 * Shared Supabase client authenticated via Auth0 ID token.
 * Used by CollectionStorageService, and ProfileService.
 */
@Injectable({ providedIn: 'root' })
export class SupabaseService {
  private readonly auth = inject(AuthService);

  private _client: SupabaseClient | null = null;
  private _config: RuntimeConfig = DEFAULT_CONFIG;
  private initPromise: Promise<void> | null = null;

  public get stateTable() { return this._config.stateTable; }

  public async getClient(): Promise<SupabaseClient | null> {
    if (!this.initPromise) this.initPromise = this.init();
    await this.initPromise;
    return this._client;
  }

  /** Auth0 sub claim for the current user, or null if not authenticated. */
  public async getCurrentUserId(): Promise<string | null> {
    return firstValueFrom(
      this.auth.idTokenClaims$.pipe(
        map(claims => {
          const sub = (claims as Record<string, unknown> | null | undefined)?.['sub'];
          return typeof sub === 'string' ? sub : null;
        }),
        filter((id): id is string => id !== null),
        take(1),
        timeout({ first: 5000 }),
        catchError(() => of(null))
      )
    );
  }

  private async init(): Promise<void> {
    try {
      const res = await fetch(new URL('app-config.json', document.baseURI).toString(), { cache: 'no-store' });
      if (!res.ok) return;
      const data = await res.json();
      const url = typeof data.supabaseUrl === 'string' ? data.supabaseUrl.trim() : '';
      const key = typeof data.supabaseKey === 'string' ? data.supabaseKey.trim()
        : typeof data.supabaseAnonKey === 'string' ? data.supabaseAnonKey.trim() : '';
      if (!url || !key) return;
      if (typeof data.stateTable === 'string' && data.stateTable.trim()) {
        this._config = { ...this._config, stateTable: data.stateTable.trim() };
      }
      this._config = { supabaseUrl: url, supabaseKey: key, stateTable: this._config.stateTable };
      this._client = createClient(url, key, {
        accessToken: async () => this.getToken(),
        auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false }
      });
    } catch {
      // config unavailable
    }
  }

  /**
   * Returns a valid (unexpired) Auth0 ID token for Supabase.
   * If the stored one has expired it is renewed with the refresh token; if that
   * isn't possible the user is sent to the Auth0 login page, so the site never
   * talks to the database with an expired login.
   */
  public async ensureFreshSession(): Promise<string | null> {
    const current = await this.readIdToken();
    if (current && !isExpiring(current.exp)) return current.raw;

    try {
      // Bypass the cache: the access token can outlive the ID token, so a normal
      // silent call may hand back the cached access token without renewing anything.
      await firstValueFrom(this.auth.getAccessTokenSilently({ cacheMode: 'off' }).pipe(take(1), timeout({ first: 15000 })));
      const renewed = await this.readIdToken();
      if (renewed && !isExpiring(renewed.exp)) return renewed.raw;
    } catch {
      // Refresh token missing or expired: fall through to a fresh login.
    }

    if (!this.redirecting) {
      this.redirecting = true;
      const target = window.location.pathname + window.location.search;
      void firstValueFrom(this.auth.loginWithRedirect({ appState: { target } }));
    }
    return null;
  }

  private redirecting = false;

  private async getToken(): Promise<string | null> {
    return this.ensureFreshSession();
  }

  private readIdToken(): Promise<{ raw: string; exp: number | null } | null> {
    return firstValueFrom(
      this.auth.idTokenClaims$.pipe(
        take(1),
        map(claims => {
          const c = claims as Record<string, unknown> | null | undefined;
          const raw = c?.['__raw'];
          const exp = c?.['exp'];
          return typeof raw === 'string' ? { raw, exp: typeof exp === 'number' ? exp : null } : null;
        }),
        timeout({ first: 5000 }),
        catchError(() => of(null))
      )
    );
  }

}

/** True when a token expiry (seconds since 1970) is in the past or within the next minute. */
function isExpiring(exp: number | null): boolean {
  if (exp === null) return false;
  return exp * 1000 - Date.now() < 60_000;
}
