import { HttpErrorResponse } from '@angular/common/http';
import { Component, DestroyRef, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { finalize } from 'rxjs';
import { AuthService, authErrorMessage } from './auth.service';
import { Icon } from './ui';
import { redirectOnSessionEnd } from './auth.guard';

@Component({
  imports: [RouterLink, Icon],
  template: `
    <section class="account-layout wrap" aria-labelledby="account-title">
      <aside class="account-sidebar">
        <p class="sidebar-title">Espace personnel</p>
        <nav class="account-nav" aria-label="Espace personnel">
          <a routerLink="/tableau-de-bord" [attr.aria-current]="profile ? null : 'page'"><fb-icon name="grid" /> Tableau de bord</a>
          <a routerLink="/profil" [attr.aria-current]="profile ? 'page' : null"><fb-icon name="user" /> Profil</a>
          <a routerLink="/demandes-de-contact"><fb-icon name="mail" /> Demandes de contact</a>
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
            @if (user.emailVerificationAvailable) {
              <section class="panel session-card" aria-labelledby="verification-title">
                <div>
                  <h2 id="verification-title">Vérification de l’adresse e-mail</h2>
                  <p class="muted">{{ user.emailVerified ? 'Votre adresse e-mail est vérifiée.' : 'Votre adresse e-mail reste à vérifier.' }}</p>
                </div>
                @if (!user.emailVerified) {
                  <div class="session-actions">
                    <button type="button" class="button secondary" (click)="resend()" [disabled]="sending()">Renvoyer le lien</button>
                    @if (emailNotice()) { <p class="feedback" role="status">{{ emailNotice() }}</p> }
                    @if (emailError()) { <p class="feedback error" role="alert">{{ emailError() }}</p> }
                  </div>
                }
              </section>
            }
          } @else {
            <div class="workspace-grid">
              <section class="panel workspace-card">
                <span class="icon-tile"><fb-icon name="case" /></span>
                <h2>Mes annonces</h2>
                <p class="muted">Consultez et gérez vos signalements d’objets perdus ou trouvés.</p>
                <a class="button secondary" routerLink="/mes-annonces">Gérer mes annonces <fb-icon name="arrow" /></a>
              </section>
              <section class="panel workspace-card">
                <span class="icon-tile"><fb-icon name="user" /></span>
                <h2>Mon compte</h2>
                <p class="muted">Retrouvez l’adresse e-mail associée à votre compte.</p>
                <a class="button secondary" routerLink="/profil">Consulter mon profil <fb-icon name="arrow" /></a>
              </section>
              <section class="panel workspace-card">
                <span class="icon-tile"><fb-icon name="mail" /></span>
                <h2>Demandes de contact</h2>
                <p class="muted">Retrouvez vos demandes reçues et envoyées.</p>
                <a class="button secondary" routerLink="/demandes-de-contact">Voir mes demandes <fb-icon name="arrow" /></a>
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
  protected readonly sending = signal(false);
  protected readonly emailNotice = signal('');
  protected readonly emailError = signal('');
  private readonly router = inject(Router);
  private readonly destroyRef = inject(DestroyRef);

  constructor() {
    redirectOnSessionEnd();
  }

  protected resend() {
    if (this.sending()) return;
    this.emailNotice.set('');
    this.emailError.set('');
    this.sending.set(true);
    this.auth.resendVerification().pipe(takeUntilDestroyed(this.destroyRef), finalize(() => this.sending.set(false))).subscribe({
      next: () => this.emailNotice.set('Si un nouvel envoi est possible, vous recevrez un lien de vérification. Vérifiez aussi vos courriers indésirables.'),
      error: (error: HttpErrorResponse) => this.emailError.set(authErrorMessage(error)),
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
