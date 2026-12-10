import { effect, inject } from '@angular/core';
import { Router, type CanActivateFn } from '@angular/router';
import { catchError, map, of } from 'rxjs';
import { AuthService } from './auth.service';

export function loginReturnUrl(value: string | null) {
  const protectedPath = /^\/(?:publier|profil|tableau-de-bord|mes-annonces(?:\/[a-f0-9]{24}(?:\/modifier)?)?)(?:[?#]|$)/i;
  return value && value.length <= 2048 && !/[\\\u0000-\u0020\u007f]/.test(value) && protectedPath.test(value)
    ? value : null;
}

export const requireSession: CanActivateFn = (_route, state) => {
  const router = inject(Router);
  const auth = inject(AuthService);
  const returnTo = loginReturnUrl(state.url);
  return auth.checkSession().pipe(
    map(user => user ? true : router.createUrlTree(['/connexion'], {
      queryParams: { returnTo, ...(auth.sessionEnded() && { session: 'expiree' }) },
    })),
    catchError(() => of(router.createUrlTree(['/connexion'], { queryParams: { returnTo, session: 'indisponible' } }))),
  );
};

export function redirectOnSessionEnd() {
  const auth = inject(AuthService);
  const router = inject(Router);
  effect(() => {
    if (auth.sessionEnded() && !router.currentNavigation()) {
      void router.navigate(['/connexion'], {
        queryParams: { returnTo: loginReturnUrl(router.url), session: 'expiree' }, replaceUrl: true,
      });
    }
  });
}
