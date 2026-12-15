import { Injectable, computed, inject, signal } from '@angular/core';
import { Observable, tap } from 'rxjs';

import { injectIsBrowser } from '../platform';
import { FortoApi } from './forto-api.service';
import { ApiUser, AuthResult, RegisterInput } from './forto-api.models';

const STORAGE_KEY = 'forto.session';

interface Stored {
  token: string;
  user: ApiUser;
}

/** Reads the `exp` claim (seconds) of a JWT without verifying it; the server does that. */
export function expiresAt(token: string): number {
  try {
    const payload = token.split('.')[1] ?? '';
    const json = JSON.parse(atob(payload.replace(/-/g, '+').replace(/_/g, '/'))) as { exp?: number };
    return (json.exp ?? 0) * 1000;
  } catch {
    return 0;
  }
}

/** The visitor's account: the token the backend gave on sign-in, kept in localStorage. */
@Injectable({ providedIn: 'root' })
export class AuthService {
  private readonly api = inject(FortoApi);
  private readonly isBrowser = injectIsBrowser();

  private readonly state = signal<Stored | null>(this.restore());

  readonly user = computed(() => this.state()?.user ?? null);
  readonly token = computed(() => this.state()?.token ?? null);
  readonly signedIn = computed(() => !!this.state());

  login(identifier: string, password: string): Observable<AuthResult> {
    return this.api.login(identifier, password).pipe(tap((r) => this.keep(r)));
  }

  register(input: RegisterInput): Observable<AuthResult> {
    return this.api.register(input).pipe(tap((r) => this.keep(r)));
  }

  logout(): void {
    this.state.set(null);
    if (this.isBrowser) localStorage.removeItem(STORAGE_KEY);
  }

  private keep(result: AuthResult): void {
    const stored: Stored = { token: result.token, user: result.user };
    this.state.set(stored);
    if (this.isBrowser) {
      try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(stored));
      } catch {
        // Private mode: the session simply lasts until the tab closes.
      }
    }
  }

  private restore(): Stored | null {
    if (!this.isBrowser) return null;
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return null;
      const stored = JSON.parse(raw) as Stored;
      if (!stored.token || expiresAt(stored.token) < Date.now() + 60_000) {
        localStorage.removeItem(STORAGE_KEY);
        return null;
      }
      return stored;
    } catch {
      return null;
    }
  }
}
