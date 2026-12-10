import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { Injectable, inject, signal } from '@angular/core';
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
  private pendingCheck?: Observable<Account | null>;
  private sessionVersion = 0;

  checkSession(): Observable<Account | null> {
    if (this.pendingCheck) return this.pendingCheck;
    const version = this.sessionVersion;
    const check = this.http.get<{ user: Account }>('/api/auth/me').pipe(
      map(result => result.user),
      catchError((error: HttpErrorResponse) => {
        return error.status === 401 ? of(null) : throwError(() => error);
      }),
      tap(user => {
        if (version === this.sessionVersion) this.account.set(user);
      }),
      finalize(() => {
        if (this.pendingCheck === check) this.pendingCheck = undefined;
      }),
      shareReplay({ bufferSize: 1, refCount: true }),
    );
    return this.pendingCheck = check;
  }

  authenticate(action: 'login' | 'register', credentials: Credentials) {
    return this.http.post<{ user: Account }>(`/api/auth/${action}`, credentials).pipe(
      tap(result => this.setSession(result.user)),
    );
  }

  logout() {
    return this.http.post<void>('/api/auth/logout', {}).pipe(tap(() => this.setSession(null)));
  }

  private setSession(user: Account | null) {
    this.sessionVersion++;
    this.pendingCheck = undefined;
    this.account.set(user);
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
