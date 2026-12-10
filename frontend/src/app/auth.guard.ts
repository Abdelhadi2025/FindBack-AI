import { inject } from '@angular/core';
import { Router, type CanActivateFn } from '@angular/router';
import { catchError, map, of } from 'rxjs';
import { AuthService } from './auth.service';

export const requireSession: CanActivateFn = () => {
  const router = inject(Router);
  return inject(AuthService).checkSession().pipe(
    map(user => user ? true : router.createUrlTree(['/connexion'])),
    catchError(() => of(router.createUrlTree(['/connexion'], { queryParams: { session: 'indisponible' } }))),
  );
};
