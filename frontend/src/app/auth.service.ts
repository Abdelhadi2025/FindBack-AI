import { HttpClient, HttpErrorResponse, type HttpResponse } from '@angular/common/http';
import { DOCUMENT, DestroyRef, Injectable, NgZone, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { catchError, finalize, map, of, shareReplay, tap, throwError, type Observable } from 'rxjs';

export interface Account {
  id: string;
  email: string;
  emailVerified?: boolean;
  emailVerificationAvailable?: boolean;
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
  private readonly destroyRef = inject(DestroyRef);
  private expiryTimer?: ReturnType<typeof setTimeout>;
  private pendingCheck?: Observable<Account | null>;
  private sessionVersion = 0;
  private expiresAt = 0;
  private renewable = false;
  private renewing = false;
  private nextRenewalAttempt = 0;

  constructor() {
    const document = inject(DOCUMENT);
    const events = ['pointerdown', 'keydown', 'input'];
    const activity = () => this.renewOnActivity();
    this.zone.runOutsideAngular(() => events.forEach(event => document.addEventListener(event, activity, { passive: true })));
    this.destroyRef.onDestroy(() => {
      clearTimeout(this.expiryTimer);
      events.forEach(event => document.removeEventListener(event, activity));
    });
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

  authenticate(action: 'login' | 'register', credentials: Credentials, expectedAccount?: string) {
    const headers = expectedAccount ? { 'X-Expected-Account': expectedAccount } : undefined;
    return this.http.post<{ user: Account } | { accepted: true; emailVerificationAvailable?: boolean }>(
      `/api/auth/${action}`, credentials, { observe: 'response', headers }).pipe(
      tap(response => {
        const body = response.body;
        if (expectedAccount && (!body || !('user' in body) || body.user.id !== expectedAccount)) {
          throw new HttpErrorResponse({ status: 401 });
        }
        if (!body || !('user' in body)) return;
        this.clearSession();
        this.ended.set(false);
        this.applySession(response.clone({ body }));
      }),
      map(response => response.body!),
    );
  }

  resendVerification() {
    return this.http.post('/api/auth/verification/resend', {});
  }

  confirmVerification(token: string) {
    return this.http.post<{ user: Account }>('/api/auth/verification/confirm', { token }).pipe(
      tap(({ user }) => {
        if (this.account()?.id === user.id) {
          this.sessionVersion++;
          this.account.set(user);
        }
      }),
    );
  }

  requestPasswordReset(email: string) {
    return this.http.post('/api/auth/password/forgot', { email });
  }

  resetPassword(token: string, password: string) {
    return this.http.post<void>('/api/auth/password/reset', { token, password }).pipe(tap(() => {
      this.clearSession();
      this.ended.set(false);
    }));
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
    this.expiresAt = 0;
    this.renewable = response.headers.get('X-Session-Renewable') === 'true';
    if (ttl === null || !/^\d{1,3}$/.test(ttl)) return;
    this.expiresAt = Date.now() + Number(ttl) * 1000;
    this.expiryTimer = this.zone.runOutsideAngular(() => setTimeout(() => {
      if (!this.renewing) this.zone.run(() => this.expireSession());
    }, Number(ttl) * 1000));
  }

  private renewOnActivity() {
    const now = Date.now();
    const remaining = this.expiresAt - now;
    if (!this.account() || !this.renewable || remaining <= 0 || remaining > 300_000 ||
        this.renewing || now < this.nextRenewalAttempt) return;
    this.renewing = true;
    this.nextRenewalAttempt = now + 15_000;
    const version = this.sessionVersion;
    this.http.post<{ user: Account }>('/api/auth/renew', {}, { observe: 'response', timeout: 5000 }).pipe(
      takeUntilDestroyed(this.destroyRef),
      finalize(() => {
        this.renewing = false;
        if (version === this.sessionVersion && this.expiresAt <= Date.now()) this.zone.run(() => this.expireSession());
      }),
    ).subscribe({
      next: response => this.zone.run(() => {
        if (version !== this.sessionVersion) return;
        if (response.body?.user.id !== this.account()?.id) {
          this.expireSession();
          return;
        }
        this.sessionVersion++;
        this.applySession(response);
      }),
      error: (error: HttpErrorResponse) => {
        if (version === this.sessionVersion && error.status === 401) this.zone.run(() => this.expireSession());
      },
    });
  }

  expireSession() {
    this.clearSession();
    this.ended.set(true);
  }

  private clearSession() {
    clearTimeout(this.expiryTimer);
    this.sessionVersion++;
    this.pendingCheck = undefined;
    this.expiresAt = 0;
    this.renewable = false;
    this.nextRenewalAttempt = 0;
    this.account.set(null);
  }
}

export function authErrorMessage(error: HttpErrorResponse): string {
  if (error.error?.code === 'ACCOUNT_EMAIL_UNAVAILABLE') return 'Les e-mails de compte sont momentanément indisponibles.';
  switch (error.status) {
    case 400: return 'Vérifiez votre adresse e-mail et votre mot de passe.';
    case 401: return 'L’adresse e-mail ou le mot de passe est incorrect.';
    case 403: return 'Cette adresse du site ne permet pas de gérer votre session.';
    case 429: return 'Trop de tentatives. Réessayez dans quelques minutes.';
    default: return 'Le service de compte est indisponible. Réessayez dans un instant.';
  }
}
