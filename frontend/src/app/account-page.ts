import { HttpErrorResponse } from '@angular/common/http';
import { Component, DestroyRef, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { finalize } from 'rxjs';
import { AuthService, authErrorMessage } from './auth.service';

@Component({
  imports: [RouterLink],
  template: `
    <section class="account-layout">
      <nav class="panel account-nav" aria-label="Espace personnel">
        <a routerLink="/tableau-de-bord" [attr.aria-current]="profile ? null : 'page'">Tableau de bord</a>
        <a routerLink="/profil" [attr.aria-current]="profile ? 'page' : null">Profil</a>
      </nav>
      <article class="panel account-panel">
        <h1>{{ profile ? 'Mon profil' : 'Tableau de bord' }}</h1>
        @if (auth.user(); as user) {
          @if (profile) {
            <dl class="account-detail">
              <dt>Adresse e-mail</dt>
              <dd>{{ user.email }}</dd>
            </dl>
          } @else {
            <p class="muted">Bienvenue dans votre espace personnel FindBack AI.</p>
            <a class="button secondary" routerLink="/profil">Consulter mon profil</a>
          }
          <div class="session-actions">
            @if (error()) { <p class="feedback error" role="alert">{{ error() }}</p> }
            <button type="button" class="button secondary" (click)="logout()" [disabled]="loading()">
              {{ loading() ? 'Déconnexion en cours…' : 'Se déconnecter' }}
            </button>
          </div>
        }
      </article>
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

  protected logout() {
    if (this.loading()) return;
    this.error.set('');
    this.loading.set(true);
    this.auth.logout().pipe(
      takeUntilDestroyed(this.destroyRef),
      finalize(() => this.loading.set(false)),
    ).subscribe({
      next: () => { void this.router.navigateByUrl('/connexion'); },
      error: (error: HttpErrorResponse) => this.error.set(authErrorMessage(error)),
    });
  }
}
