import { HttpErrorResponse } from '@angular/common/http';
import { Component, DestroyRef, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormBuilder, ReactiveFormsModule, Validators, type ValidatorFn } from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { finalize } from 'rxjs';
import { AuthService, authErrorMessage } from './auth.service';

const passwordByteLimit: ValidatorFn = control =>
  new TextEncoder().encode(control.value).length > 72 ? { passwordBytes: true } : null;

@Component({
  imports: [ReactiveFormsModule, RouterLink],
  template: `
    <section class="auth-layout">
      <aside class="auth-intro">
        <h2>Retrouver ses objets perdus, plus simplement.</h2>
        <p>Votre compte FindBack AI vous donne accès à votre espace personnel.</p>
      </aside>
      <div class="panel auth-panel">
        <h1>{{ register ? 'Créer un compte' : 'Connexion' }}</h1>
        @if (sessionUnavailable) {
          <p class="feedback" role="status">Impossible de vérifier la session. Vous pouvez réessayer de vous connecter.</p>
        }
        <form [formGroup]="form" (ngSubmit)="submit()" novalidate>
          <div class="field">
            <label for="email">Adresse e-mail</label>
            <input id="email" type="email" formControlName="email" autocomplete="email"
              [attr.aria-invalid]="email.invalid && email.touched ? 'true' : null"
              [attr.aria-describedby]="email.invalid && email.touched ? 'email-error' : null">
            @if (email.invalid && email.touched) {
              <p id="email-error" class="field-error">Saisissez une adresse e-mail valide.</p>
            }
          </div>
          <div class="field">
            <label for="password">Mot de passe</label>
            <input id="password" type="password" formControlName="password"
              [attr.autocomplete]="register ? 'new-password' : 'current-password'"
              [attr.aria-invalid]="password.invalid && password.touched ? 'true' : null"
              [attr.aria-describedby]="password.invalid && password.touched ? 'password-error' : register ? 'password-hint' : null">
            @if (register) {
              <p id="password-hint" class="muted hint">Au moins 12 caractères.</p>
            }
            @if (password.invalid && password.touched) {
              <p id="password-error" class="field-error">
                {{ password.hasError('passwordBytes') ? 'Le mot de passe dépasse 72 octets.' :
                  register ? 'Saisissez au moins 12 caractères.' : 'Saisissez votre mot de passe.' }}
              </p>
            }
          </div>
          @if (error()) { <p class="feedback error" role="alert">{{ error() }}</p> }
          <button class="button primary full" type="submit" [disabled]="loading()">
            {{ loading() ? (register ? 'Création en cours…' : 'Connexion en cours…') :
              (register ? 'Créer mon compte' : 'Me connecter') }}
          </button>
        </form>
        <p class="switch-link">
          {{ register ? 'Vous avez déjà un compte ?' : 'Vous découvrez FindBack AI ?' }}
          <a [routerLink]="register ? '/connexion' : '/inscription'">
            {{ register ? 'Se connecter' : 'Créer un compte' }}
          </a>
        </p>
      </div>
    </section>
  `,
})
export class AuthForm {
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly auth = inject(AuthService);
  private readonly destroyRef = inject(DestroyRef);
  protected readonly register = this.route.snapshot.data['register'] === true;
  protected readonly sessionUnavailable = this.route.snapshot.queryParamMap.get('session') === 'indisponible';
  protected readonly loading = signal(false);
  protected readonly error = signal('');
  protected readonly form = inject(FormBuilder).nonNullable.group({
    email: ['', [Validators.required, Validators.email, Validators.maxLength(254)]],
    password: ['', [Validators.required, passwordByteLimit, ...(this.register ? [Validators.minLength(12)] : [])]],
  });
  protected readonly email = this.form.controls.email;
  protected readonly password = this.form.controls.password;

  protected submit() {
    if (this.loading()) return;
    this.email.setValue(this.email.value.trim());
    this.error.set('');
    if (this.form.invalid) {
      this.form.markAllAsTouched();
      return;
    }

    this.loading.set(true);
    this.auth.authenticate(this.register ? 'register' : 'login', this.form.getRawValue()).pipe(
      takeUntilDestroyed(this.destroyRef),
      finalize(() => this.loading.set(false)),
    ).subscribe({
      next: () => { void this.router.navigateByUrl('/tableau-de-bord'); },
      error: (error: HttpErrorResponse) => this.error.set(authErrorMessage(error)),
    });
  }
}
