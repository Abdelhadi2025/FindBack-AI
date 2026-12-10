import { Component, inject } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { AuthService } from './auth.service';

@Component({
  imports: [RouterLink, RouterLinkActive, RouterOutlet],
  selector: 'app-root',
  template: `
    <header class="site-header">
      <div class="site-bar">
        <a class="brand" routerLink="/"><span class="brand-mark" aria-hidden="true">F</span> FindBack AI</a>
        <nav class="site-nav" aria-label="Navigation principale">
          <a routerLink="/etat-du-service" routerLinkActive="current" ariaCurrentWhenActive="page">État du service</a>
          @if (auth.user()) {
            <a routerLink="/tableau-de-bord" routerLinkActive="current" ariaCurrentWhenActive="page">Mon espace</a>
          } @else {
            <a routerLink="/connexion" routerLinkActive="current" ariaCurrentWhenActive="page">Connexion</a>
            <a class="button primary" routerLink="/inscription">Créer un compte</a>
          }
        </nav>
      </div>
    </header>
    <main>
      <router-outlet />
    </main>
  `,
})
export class App {
  protected readonly auth = inject(AuthService);

  constructor() {
    this.auth.checkSession().pipe(takeUntilDestroyed()).subscribe({
      error: () => { /* Protected routes report unavailable session checks. */ },
    });
  }
}
