import { Location } from '@angular/common';
import { HttpErrorResponse } from '@angular/common/http';
import { Component, DestroyRef, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { finalize, type Observable } from 'rxjs';
import { AuthService, authErrorMessage } from './auth.service';
import { Icon } from './ui';

type Mode = 'forgot' | 'reset' | 'verify';

@Component({
  imports: [ReactiveFormsModule, RouterLink, Icon],
  template: `
    <section class="auth-layout wrap" aria-labelledby="email-action-title">
      <div class="panel auth-panel">
        <span class="icon-tile"><fb-icon [name]="mode === 'verify' ? 'mail' : 'lock'" /></span>
        <h1 id="email-action-title">{{ title }}</h1>
        @if (message()) {
          <p class="feedback" role="status">{{ message() }}</p>
        } @else if (mode !== 'forgot' && !hasToken) {
          <p class="feedback error" role="alert">Ce lien est incomplet. Demandez un nouveau lien.</p>
        } @else {
          <form [formGroup]="form" (ngSubmit)="submit()" [attr.aria-busy]="loading()" novalidate>
            @if (mode === 'forgot') {
              <div class="field">
                <label for="recovery-email">Adresse e-mail</label>
                <input id="recovery-email" type="email" autocomplete="email" formControlName="email"
                  [attr.aria-invalid]="email.invalid && email.touched ? 'true' : null"
                  [attr.aria-describedby]="email.invalid && email.touched ? 'recovery-email-error' : null">
                @if (email.invalid && email.touched) {
                  <p id="recovery-email-error" class="field-error" role="alert">Saisissez une adresse e-mail valide.</p>
                }
              </div>
            } @else if (mode === 'reset') {
              <div class="field">
                <label for="new-password">Nouveau mot de passe</label>
                <input id="new-password" type="password" autocomplete="new-password" formControlName="password"
                  [attr.aria-invalid]="password.invalid && password.touched ? 'true' : null"
                  [attr.aria-describedby]="password.invalid && password.touched ? 'new-password-error' : 'new-password-hint'">
                <p id="new-password-hint" class="muted hint">Au moins 12 caractères et 72 octets maximum.</p>
                @if (password.invalid && password.touched) {
                  <p id="new-password-error" class="field-error" role="alert">
                    {{ password.hasError('passwordBytes') ? 'Le mot de passe dépasse 72 octets.' : 'Saisissez au moins 12 caractères.' }}
                  </p>
                }
              </div>
              <div class="field">
                <label for="confirm-password">Confirmez le nouveau mot de passe</label>
                <input id="confirm-password" type="password" autocomplete="new-password" formControlName="confirmation"
                  [attr.aria-invalid]="confirmationInvalid() ? 'true' : null"
                  [attr.aria-describedby]="confirmationInvalid() ? 'confirm-password-error' : null">
                @if (confirmationInvalid()) {
                  <p id="confirm-password-error" class="field-error" role="alert">Les deux mots de passe doivent correspondre.</p>
                }
              </div>
            } @else {
              <p class="muted">Ouvrez ce lien après vous être connecté au compte qui a demandé la vérification.</p>
            }
            @if (error()) { <p class="feedback error" role="alert">{{ error() }}</p> }
            <button type="submit" class="button primary full" [disabled]="loading()">
              {{ loading() ? 'En cours…' : action }}
            </button>
          </form>
        }
        <p class="switch-link">
          @if (mode === 'verify' && message()) {
            <a routerLink="/profil">Accéder à mon profil</a>
          } @else {
            <a routerLink="/connexion">Se connecter</a>
          }
          @if (mode === 'reset' && !message()) {
            · <a routerLink="/mot-de-passe-oublie">Demander un nouveau lien</a>
          }
        </p>
      </div>
    </section>
  `,
})
export class AccountEmailPage {
  private readonly route = inject(ActivatedRoute);
  private readonly auth = inject(AuthService);
  private readonly destroyRef = inject(DestroyRef);
  protected readonly mode: Mode = this.route.snapshot.data['mode'];
  private token = this.route.snapshot.fragment ?? '';
  protected readonly hasToken = /^[A-Za-z0-9_-]{43}$/.test(this.token);
  protected readonly title = {
    forgot: 'Mot de passe oublié', reset: 'Réinitialiser mon mot de passe', verify: 'Vérifier mon adresse e-mail',
  }[this.mode];
  protected readonly action = {
    forgot: 'Envoyer un lien', reset: 'Enregistrer mon mot de passe', verify: 'Confirmer mon adresse',
  }[this.mode];
  protected readonly message = signal('');
  protected readonly error = signal('');
  protected readonly loading = signal(false);
  protected readonly form = inject(FormBuilder).nonNullable.group({
    email: ['', [Validators.required, Validators.email, Validators.maxLength(254)]],
    password: ['', [Validators.minLength(12), Validators.required,
      control => new TextEncoder().encode(control.value).length > 72 ? { passwordBytes: true } : null]],
    confirmation: [''],
  });
  protected readonly email = this.form.controls.email;
  protected readonly password = this.form.controls.password;
  protected readonly confirmation = this.form.controls.confirmation;

  constructor() {
    const location = inject(Location);
    if (this.token) location.replaceState(location.path());
  }

  protected confirmationInvalid() {
    return this.confirmation.touched && (!this.confirmation.value || this.confirmation.value !== this.password.value);
  }

  protected submit() {
    if (this.loading() || this.message() || (this.mode !== 'forgot' && !this.hasToken)) return;
    this.error.set('');
    let request: Observable<unknown>;
    if (this.mode === 'forgot') {
      this.email.setValue(this.email.value.trim());
      this.email.markAsTouched();
      if (this.email.invalid) return;
      request = this.auth.requestPasswordReset(this.email.value);
    } else if (this.mode === 'reset') {
      this.password.markAsTouched();
      this.confirmation.markAsTouched();
      if (this.password.invalid || this.confirmationInvalid()) return;
      request = this.auth.resetPassword(this.token, this.password.value);
    } else {
      request = this.auth.confirmVerification(this.token);
    }

    this.loading.set(true);
    request.pipe(takeUntilDestroyed(this.destroyRef), finalize(() => this.loading.set(false))).subscribe({
      next: () => {
        this.token = '';
        this.form.reset();
        this.message.set({
          forgot: 'Si un compte correspond à cette adresse, un lien pourra vous être envoyé. Vérifiez aussi vos courriers indésirables.',
          reset: 'Votre mot de passe a été modifié. Reconnectez-vous avec le nouveau mot de passe.',
          verify: 'Votre adresse e-mail est vérifiée.',
        }[this.mode]);
      },
      error: (error: HttpErrorResponse) => this.error.set(
        error.error?.code === 'ACCOUNT_LINK_INVALID' ? 'Ce lien est invalide, a expiré ou appartient à un autre compte.' :
          this.mode === 'verify' && error.status === 401 ? 'Connectez-vous au bon compte, puis rouvrez le lien reçu par e-mail.' :
            authErrorMessage(error)),
    });
  }
}
