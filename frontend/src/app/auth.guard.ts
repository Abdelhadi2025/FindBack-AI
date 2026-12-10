import { effect, inject } from '@angular/core';
import { Router, type CanActivateFn } from '@angular/router';
import { catchError, map, of } from 'rxjs';
import { AuthService } from './auth.service';

export const requireSession: CanActivateFn = () => {
  const router = inject(Router);
  const auth = inject(AuthService);
  return auth.checkSession().pipe(
    map(user => user ? true : router.createUrlTree(['/connexion'], {
      queryParams: auth.sessionEnded() ? { session: 'expiree' } : {},
    })),
    catchError(() => of(router.createUrlTree(['/connexion'], { queryParams: { session: 'indisponible' } }))),
  );
};

export function redirectOnSessionEnd() {
  const auth = inject(AuthService);
  const router = inject(Router);
  effect(() => {
    if (auth.sessionEnded() && !router.currentNavigation()) {
      void router.navigate(['/connexion'], { queryParams: { session: 'expiree' }, replaceUrl: true });
    }
  });
}
