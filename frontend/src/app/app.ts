import { Component, DOCUMENT, ElementRef, inject, signal, viewChild } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { NavigationEnd, Router, RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { filter, fromEvent } from 'rxjs';
import { AuthService } from './auth.service';
import { Brand, Icon } from './ui';

@Component({
  imports: [RouterLink, RouterLinkActive, RouterOutlet, Brand, Icon],
  selector: 'app-root',
  host: { '(document:keydown.escape)': 'closeMenu(true)' },
  template: `
    <a class="skip-link" href="#contenu" (click)="skipToContent($event)">Aller au contenu</a>
    <header class="site-header">
      <div class="site-bar wrap">
        <fb-brand />
        <nav class="site-nav" aria-label="Navigation principale">
          <a class="nav-link" routerLink="/annonces" routerLinkActive="current" ariaCurrentWhenActive="page">Annonces</a>
          @if (auth.user()) {
            <a class="nav-link" routerLink="/demandes-de-contact" routerLinkActive="current" ariaCurrentWhenActive="page">Contacts</a>
            <a class="nav-link" routerLink="/tableau-de-bord" routerLinkActive="current" ariaCurrentWhenActive="page">Mon espace</a>
          } @else {
            <a class="nav-link" routerLink="/connexion" routerLinkActive="current" ariaCurrentWhenActive="page">Connexion</a>
            <a class="button secondary small" routerLink="/inscription">Créer un compte</a>
          }
        </nav>
        <a class="button primary small site-publish" routerLink="/publier"><fb-icon name="plus" /> Publier</a>
        <button #menuButton class="icon-button menu-toggle" type="button" aria-controls="site-menu"
          [attr.aria-expanded]="menuOpen()" [attr.aria-label]="menuOpen() ? 'Fermer le menu' : 'Ouvrir le menu'"
          (click)="menuOpen.set(!menuOpen())">
          <fb-icon [name]="menuOpen() ? 'x' : 'menu'" />
        </button>
      </div>
      @if (menuOpen()) {
        <nav id="site-menu" class="site-menu" aria-label="Menu">
          <div class="wrap">
            <a routerLink="/annonces" routerLinkActive="current" ariaCurrentWhenActive="page"><fb-icon name="search" /> Annonces</a>
            @if (auth.user()) {
              <a routerLink="/tableau-de-bord" routerLinkActive="current" ariaCurrentWhenActive="page"><fb-icon name="grid" /> Tableau de bord</a>
              <a routerLink="/mes-annonces" routerLinkActive="current" ariaCurrentWhenActive="page"><fb-icon name="layers" /> Mes annonces</a>
              <a routerLink="/demandes-de-contact" routerLinkActive="current" ariaCurrentWhenActive="page"><fb-icon name="inbox" /> Demandes de contact</a>
              <a routerLink="/profil" routerLinkActive="current" ariaCurrentWhenActive="page"><fb-icon name="user" /> Profil</a>
            } @else {
              <a routerLink="/connexion" routerLinkActive="current" ariaCurrentWhenActive="page"><fb-icon name="lock" /> Connexion</a>
              <a routerLink="/inscription" routerLinkActive="current" ariaCurrentWhenActive="page"><fb-icon name="user" /> Créer un compte</a>
            }
            <a class="site-menu-quiet" routerLink="/etat-du-service" routerLinkActive="current" ariaCurrentWhenActive="page"><fb-icon name="activity" /> État du service</a>
          </div>
        </nav>
      }
    </header>
    <main #content id="contenu" tabindex="-1">
      <router-outlet />
    </main>
    <footer class="site-footer">
      <div class="wrap site-footer-inner">
        <div class="site-footer-brand">
          <fb-brand />
          <p class="muted">Objets perdus et trouvés du campus SophiaTech. Pilote expérimental, sans validation officielle de l’université.</p>
        </div>
        <nav aria-label="Pied de page">
          <a routerLink="/annonces">Annonces</a>
          <a routerLink="/publier">Publier une annonce</a>
          <a routerLink="/" fragment="fonctionnement">Fonctionnement</a>
          <a routerLink="/etat-du-service">État du service</a>
        </nav>
      </div>
    </footer>
  `,
})
export class App {
  protected readonly auth = inject(AuthService);
  protected readonly menuOpen = signal(false);
  private readonly content = viewChild.required<ElementRef<HTMLElement>>('content');
  private readonly menuButton = viewChild.required<ElementRef<HTMLButtonElement>>('menuButton');

  constructor() {
    this.auth.checkSession().pipe(takeUntilDestroyed()).subscribe({
      error: () => { /* Protected routes report unavailable session checks. */ },
    });
    const router = inject(Router);
    const document = inject(DOCUMENT);
    const mobile = document.defaultView?.matchMedia?.('(max-width: 47.99rem)');
    if (mobile) {
      fromEvent<MediaQueryListEvent>(mobile, 'change').pipe(takeUntilDestroyed()).subscribe(event => {
        if (!event.matches) this.closeMenu();
      });
    }
    let path: string | null = null;
    router.events.pipe(filter(event => event instanceof NavigationEnd), takeUntilDestroyed()).subscribe(() => {
      this.menuOpen.set(false);
      // A new page starts at the top. Query and fragment changes keep the current position.
      const tree = router.parseUrl(router.url);
      const next = (tree.root.children['primary']?.segments ?? []).map(segment => segment.path).join('/');
      if (path !== null && next !== path && !tree.fragment && document.scrollingElement) document.scrollingElement.scrollTop = 0;
      path = next;
    });
  }

  protected closeMenu(restoreFocus = false) {
    if (!this.menuOpen()) return;
    this.menuOpen.set(false);
    if (restoreFocus) this.menuButton().nativeElement.focus();
  }

  protected skipToContent(event: MouseEvent) {
    event.preventDefault();
    this.content().nativeElement.focus();
  }
}
