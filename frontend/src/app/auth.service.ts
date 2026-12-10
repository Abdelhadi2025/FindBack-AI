import { HttpClient, HttpErrorResponse, type HttpResponse } from '@angular/common/http';
import { DestroyRef, Injectable, NgZone, inject, signal } from '@angular/core';
import { catchError, finalize, map, of, shareReplay, tap, throwError, type Observable } from 'rxjs';

export interface Account {
  id: string;
  email: string;
}

interface Credentials {
  email: string;
  password: string;
}

@Injectable({ providedIn: 'root' })
export class AuthService {
  private readonly http = inject(HttpClient);
  private readonly account = signal<Account | null>(null);
  readonly user = this.account.asReadonly();
  private readonly ended = signal(false);
  readonly sessionEnded = this.ended.asReadonly();
  private readonly zone = inject(NgZone);
  private expiryTimer?: ReturnType<typeof setTimeout>;
  private pendingCheck?: Observable<Account | null>;
  private sessionVersion = 0;

  constructor() {
    inject(DestroyRef).onDestroy(() => clearTimeout(this.expiryTimer));
  }

  checkSession(): Observable<Account | null> {
    if (this.pendingCheck) return this.pendingCheck;
    const version = this.sessionVersion;
    const check = this.http.get<{ user: Account }>('/api/auth/me', { observe: 'response' }).pipe(
      map(response => {
        if (version === this.sessionVersion) this.applySession(response);
        return this.account();
      }),
      catchError((error: HttpErrorResponse) => {
        if (version !== this.sessionVersion) return of(this.account());
        if (error.status !== 401) return throwError(() => error);
        if (this.account() || error.error?.code === 'SESSION_EXPIRED') this.expireSession();
        return of(null);
      }),
      finalize(() => {
        if (this.pendingCheck === check) this.pendingCheck = undefined;
      }),
      shareReplay({ bufferSize: 1, refCount: true }),
    );
    return this.pendingCheck = check;
  }

  authenticate(action: 'login' | 'register', credentials: Credentials) {
    return this.http.post<{ user: Account }>(`/api/auth/${action}`, credentials, { observe: 'response' }).pipe(
      tap(response => {
        this.clearSession();
        this.ended.set(false);
        this.applySession(response);
      }),
      map(response => response.body!),
    );
  }

  logout(): Observable<'revoked' | 'local-only'> {
    return this.http.post<void>('/api/auth/logout', {}).pipe(
      map(() => 'revoked' as const),
      catchError((error: HttpErrorResponse) =>
        error.status === 503 && error.error?.code === 'SESSION_REVOCATION_UNCONFIRMED'
          ? of('local-only' as const)
          : throwError(() => error)),
      tap(() => {
        this.clearSession();
        this.ended.set(false);
      }),
    );
  }

  private applySession(response: HttpResponse<{ user: Account }>) {
    this.account.set(response.body?.user ?? null);
    clearTimeout(this.expiryTimer);
    const ttl = response.headers.get('X-Session-Ttl');
    if (ttl === null || !/^\d{1,3}$/.test(ttl)) return;
    this.expiryTimer = this.zone.runOutsideAngular(() => setTimeout(() => {
      this.zone.run(() => this.expireSession());
    }, Number(ttl) * 1000));
  }

  private expireSession() {
    this.clearSession();
    this.ended.set(true);
  }

  private clearSession() {
    clearTimeout(this.expiryTimer);
    this.sessionVersion++;
    this.pendingCheck = undefined;
    this.account.set(null);
  }
}

export function authErrorMessage(error: HttpErrorResponse): string {
  switch (error.status) {
    case 400: return 'Vérifiez votre adresse e-mail et votre mot de passe.';
    case 401: return 'L’adresse e-mail ou le mot de passe est incorrect.';
    case 403: return 'Cette adresse du site ne permet pas de gérer votre session.';
    case 409: return 'Un compte utilise déjà cette adresse e-mail.';
    case 429: return 'Trop de tentatives. Réessayez dans quelques minutes.';
    default: return 'Le service de compte est indisponible. Réessayez dans un instant.';
  }
}
