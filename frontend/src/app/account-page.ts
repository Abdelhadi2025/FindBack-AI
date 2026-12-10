import { HttpErrorResponse } from '@angular/common/http';
import { Component, DestroyRef, effect, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { finalize } from 'rxjs';
import { AuthService, authErrorMessage } from './auth.service';
import { Icon } from './ui';

@Component({
  imports: [RouterLink, Icon],
  template: `
    <section class="account-layout wrap" aria-labelledby="account-title">
      <aside class="account-sidebar">
        <p class="sidebar-title">Espace personnel</p>
        <nav class="account-nav" aria-label="Espace personnel">
          <a routerLink="/tableau-de-bord" [attr.aria-current]="profile ? null : 'page'"><fb-icon name="grid" /> Tableau de bord</a>
          <a routerLink="/profil" [attr.aria-current]="profile ? 'page' : null"><fb-icon name="user" /> Profil</a>
        </nav>
      </aside>
      <div class="account-content">
        <div class="account-heading">
          <h1 id="account-title">{{ profile ? 'Mon profil' : 'Tableau de bord' }}</h1>
          <p class="muted">{{ profile ? 'Consultez les informations de votre compte et gérez votre session.' : 'Retrouvez votre profil et les informations sur les fonctionnalités à venir.' }}</p>
        </div>
        @if (auth.user(); as user) {
          @if (profile) {
            <section class="panel profile-card" aria-labelledby="profile-details">
              <span class="avatar" aria-hidden="true">{{ user.email.charAt(0).toUpperCase() }}</span>
              <div>
                <h2 id="profile-details">Informations du compte</h2>
                <dl class="account-detail">
                  <dt><fb-icon name="mail" /> Adresse e-mail</dt>
                  <dd>{{ user.email }}</dd>
                </dl>
              </div>
            </section>
          } @else {
            <div class="workspace-grid">
              <section class="panel workspace-card">
                <span class="icon-tile"><fb-icon name="case" /></span>
                <h2>Aucun signalement</h2>
                <p class="muted">Les annonces d’objets perdus et trouvés apparaîtront ici lorsque les signalements seront disponibles.</p>
              </section>
              <section class="panel workspace-card">
                <span class="icon-tile"><fb-icon name="user" /></span>
                <h2>Mon compte</h2>
                <p class="muted">Retrouvez l’adresse e-mail associée à votre compte.</p>
                <a class="button secondary" routerLink="/profil">Consulter mon profil <fb-icon name="arrow" /></a>
              </section>
            </div>
          }
          <section class="panel session-card" aria-labelledby="session-title">
            <div><h2 id="session-title">Session</h2><p class="muted">Déconnectez-vous de cet appareil.</p></div>
            <div class="session-actions">
              <button type="button" class="button secondary" (click)="logout()" [disabled]="loading()">
                <fb-icon name="logout" /> {{ loading() ? 'Déconnexion en cours…' : 'Se déconnecter' }}
              </button>
              @if (error()) { <p class="feedback error" role="alert">{{ error() }}</p> }
            </div>
          </section>
        }
      </div>
    </section>
  `,
})
export class AccountPage {
  protected readonly auth = inject(AuthService);
  protected readonly profile = inject(ActivatedRoute).snapshot.data['profile'] === true;
  protected readonly loading = signal(false);
  protected readonly error = signal('');
  private readonly router = inject(Router);
  private readonly destroyRef = inject(DestroyRef);

  constructor() {
    effect(() => {
      if (this.auth.sessionEnded() && !this.router.currentNavigation()) {
        void this.router.navigate(['/connexion'], { queryParams: { session: 'expiree' }, replaceUrl: true });
      }
    });
  }

  protected logout() {
    if (this.loading()) return;
    this.error.set('');
    this.loading.set(true);
    this.auth.logout().pipe(
      takeUntilDestroyed(this.destroyRef),
      finalize(() => this.loading.set(false)),
    ).subscribe({
      next: outcome => {
        void this.router.navigate(['/connexion'], {
          queryParams: outcome === 'local-only' ? { session: 'deconnexion-locale' } : {},
          replaceUrl: true,
        });
      },
      error: (error: HttpErrorResponse) => this.error.set(authErrorMessage(error)),
    });
  }
}
