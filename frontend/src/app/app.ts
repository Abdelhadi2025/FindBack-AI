import { Component, ElementRef, inject, viewChild } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { AuthService } from './auth.service';
import { Brand, Icon } from './ui';

@Component({
  imports: [RouterLink, RouterLinkActive, RouterOutlet, Brand, Icon],
  selector: 'app-root',
  template: `
    <a class="skip-link" href="#contenu" (click)="skipToContent($event)">Aller au contenu</a>
    <header class="site-header">
      <div class="site-bar wrap">
        <fb-brand />
        <nav class="site-nav" aria-label="Navigation principale">
          <a class="health-link" routerLink="/etat-du-service" routerLinkActive="current"
            ariaCurrentWhenActive="page" aria-label="État du service"><fb-icon name="activity" /><span>État du service</span></a>
          <a class="nav-link" routerLink="/annonces" routerLinkActive="current" ariaCurrentWhenActive="page">Annonces</a>
          <a class="button primary" routerLink="/publier">Publier</a>
          @if (auth.user()) {
            <a class="nav-link" routerLink="/demandes-de-contact" routerLinkActive="current" ariaCurrentWhenActive="page">Contacts</a>
            <a class="button secondary" routerLink="/tableau-de-bord" routerLinkActive="current" ariaCurrentWhenActive="page"><fb-icon name="grid" /> Mon espace</a>
          } @else {
            <a class="nav-link" routerLink="/connexion" routerLinkActive="current" ariaCurrentWhenActive="page">Connexion</a>
            <a class="button secondary" routerLink="/inscription">Créer un compte</a>
          }
        </nav>
      </div>
    </header>
    <main #content id="contenu" tabindex="-1">
      <router-outlet />
    </main>
  `,
})
export class App {
  protected readonly auth = inject(AuthService);
  private readonly content = viewChild.required<ElementRef<HTMLElement>>('content');

  constructor() {
    this.auth.checkSession().pipe(takeUntilDestroyed()).subscribe({
      error: () => { /* Protected routes report unavailable session checks. */ },
    });
  }

  protected skipToContent(event: MouseEvent) {
    event.preventDefault();
    this.content().nativeElement.focus();
  }
}
