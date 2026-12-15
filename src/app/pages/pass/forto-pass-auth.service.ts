import { HttpClient, HttpErrorResponse, HttpHeaders } from '@angular/common/http';
import { Injectable, computed, inject, signal } from '@angular/core';
import { Observable, map, of, switchMap, tap, timeout } from 'rxjs';

import { expiresAt } from '../../core/api/auth.service';
import { LOYA_CONFIG, loyaUrl } from '../../core/api/loya.config';
import { injectIsBrowser } from '../../core/platform';
import { LoginRequest, RegisterRequest } from './forto-pass.models';
import { findToken } from './loya-json';

/**
 * The member's Loya session: the JWT from POST /api/Auth/login (or register), kept in localStorage
 * in the browser only. Every Loya call made for the member sends it as `Authorization: Bearer`.
 */
@Injectable({ providedIn: 'root' })
export class FortoPassAuth {
  private readonly http = inject(HttpClient);
  private readonly isBrowser = injectIsBrowser();

  private readonly tokenState = signal<string | null>(this.restore());

  readonly token = this.tokenState.asReadonly();
  readonly signedIn = computed(() => !!this.tokenState());

  login(request: LoginRequest): Observable<string> {
    return this.http.post<unknown>(loyaUrl('Auth/login'), request).pipe(
      timeout(LOYA_CONFIG.timeoutMs),
      map((body) => {
        const token = findToken(body);
        if (!token) throw new Error('السيرفر ما رجّعش بيانات الدخول. جرّب تسجّل دخول تاني.');
        return token;
      }),
      tap((token) => this.keep(token)),
    );
  }

  /** Creates the account, then signs in with it when the register response carries no token. */
  register(request: Omit<RegisterRequest, 'role'>): Observable<string> {
    const body: RegisterRequest = { ...request, role: LOYA_CONFIG.customerRole };
    return this.http.post<unknown>(loyaUrl('Auth/register'), body).pipe(
      timeout(LOYA_CONFIG.timeoutMs),
      switchMap((res) => {
        const token = findToken(res);
        if (token) {
          this.keep(token);
          return of(token);
        }
        return this.login({ emailOrPhone: request.email, password: request.password });
      }),
    );
  }

  logout(): void {
    this.tokenState.set(null);
    if (!this.isBrowser) return;
    try {
      localStorage.removeItem(LOYA_CONFIG.tokenStorageKey);
    } catch {
      // Storage blocked: nothing was saved.
    }
  }

  /** Headers for a member call; throws a 401 when there is no session so callers handle one path. */
  headers(): HttpHeaders {
    const token = this.tokenState();
    if (!token) throw new HttpErrorResponse({ status: 401, statusText: 'Unauthorized' });
    return new HttpHeaders({ Authorization: `Bearer ${token}` });
  }

  private keep(token: string): void {
    this.tokenState.set(token);
    if (!this.isBrowser) return;
    try {
      localStorage.setItem(LOYA_CONFIG.tokenStorageKey, token);
    } catch {
      // Private mode: the session lasts until the tab closes.
    }
  }

  private restore(): string | null {
    if (!this.isBrowser) return null;
    try {
      const token = localStorage.getItem(LOYA_CONFIG.tokenStorageKey);
      if (!token) return null;
      // A token without a readable `exp` is kept; the server answers 401 once it is no good.
      const exp = expiresAt(token);
      if (exp && exp < Date.now() + 60_000) {
        localStorage.removeItem(LOYA_CONFIG.tokenStorageKey);
        return null;
      }
      return token;
    } catch {
      return null;
    }
  }
}
