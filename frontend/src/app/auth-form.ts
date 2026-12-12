import { HttpErrorResponse } from '@angular/common/http';
import { Component, DestroyRef, inject, signal } from '@angular/core';
import { takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
import { FormBuilder, ReactiveFormsModule, Validators, type ValidatorFn } from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { finalize, map } from 'rxjs';
import { AuthService, authErrorMessage } from './auth.service';
import { loginReturnUrl } from './auth.guard';
import { Icon } from './ui';

const passwordByteLimit: ValidatorFn = control =>
  new TextEncoder().encode(control.value).length > 72 ? { passwordBytes: true } : null;

@Component({
  imports: [ReactiveFormsModule, RouterLink, Icon],
  template: `
    <section class="auth-layout wrap" aria-labelledby="auth-title">
      <div class="panel auth-panel">
        <span class="icon-tile"><fb-icon [name]="register ? 'user' : 'lock'" /></span>
        <h1 id="auth-title">{{ register ? 'Créer un compte' : 'Connexion' }}</h1>
        <p class="muted auth-description">{{ register ? 'Commencez par créer votre espace personnel.' : 'Retrouvez votre espace personnel FindBack AI.' }}</p>
        @if (sessionNotice(); as notice) {
          <p class="feedback" role="status">{{ notice }}</p>
        }
        <form [formGroup]="form" (ngSubmit)="submit()" [attr.aria-busy]="loading()" novalidate>
          <div class="field">
            <label for="email">Adresse e-mail</label>
            <input id="email" type="email" formControlName="email" autocomplete="username" placeholder="vous@exemple.fr"
              [attr.aria-invalid]="email.invalid && email.touched ? 'true' : null"
              [attr.aria-describedby]="email.invalid && email.touched ? 'email-error' : null">
            @if (email.invalid && email.touched) {
              <p id="email-error" class="field-error" role="alert">Saisissez une adresse e-mail valide.</p>
            }
          </div>
          <div class="field">
            <label for="password">Mot de passe</label>
            <div class="password-field">
              <input id="password" [type]="passwordVisible() ? 'text' : 'password'" formControlName="password"
                [attr.autocomplete]="register ? 'new-password' : 'current-password'"
                [attr.aria-invalid]="password.invalid && password.touched ? 'true' : null"
                [attr.aria-describedby]="password.invalid && password.touched ? 'password-error' : register ? 'password-hint' : null">
              <button class="password-toggle" type="button" aria-controls="password"
                [attr.aria-label]="passwordVisible() ? 'Masquer le mot de passe' : 'Afficher le mot de passe'"
                (click)="passwordVisible.set(!passwordVisible())">
                <fb-icon [name]="passwordVisible() ? 'eye-off' : 'eye'" />
              </button>
            </div>
            @if (register) {
              <p id="password-hint" class="muted hint">Au moins 12 caractères.</p>
            }
            @if (password.invalid && password.touched) {
              <p id="password-error" class="field-error" role="alert">
                {{ password.hasError('passwordBytes') ? 'Le mot de passe dépasse 72 octets.' :
                  register ? 'Saisissez au moins 12 caractères.' : 'Saisissez votre mot de passe.' }}
              </p>
            }
          </div>
          @if (error()) { <p class="feedback error" role="alert">{{ error() }}</p> }
          <button class="button primary full" type="submit" [disabled]="loading()" [attr.aria-busy]="loading()">
            {{ loading() ? (register ? 'Création en cours…' : 'Connexion en cours…') :
              (register ? 'Créer mon compte' : 'Me connecter') }}
          </button>
        </form>
        @if (!register) { <p class="switch-link"><a routerLink="/mot-de-passe-oublie">Mot de passe oublié ?</a></p> }
        <p class="switch-link">
          {{ register ? 'Vous avez déjà un compte ?' : 'Vous découvrez FindBack AI ?' }}
          <a [routerLink]="register ? '/connexion' : '/inscription'">
            {{ register ? 'Se connecter' : 'Créer un compte' }}
          </a>
        </p>
      </div>
      <aside class="auth-intro">
        <div class="auth-illustration" aria-hidden="true"><div class="auth-ring"></div><fb-icon name="mark" /></div>
        <div>
          <h2>Votre compte reste privé.</h2>
          <p>Votre adresse e-mail est liée à votre compte et ne s’affiche jamais sur les annonces.</p>
          <ul class="auth-points">
            <li><fb-icon name="shield" /> Partage de l’adresse uniquement avec votre accord, demande par demande</li>
            <li><fb-icon name="lock" /> Signes distinctifs et indices visibles seulement par les personnes concernées</li>
            <li><fb-icon name="layers" /> Un seul compte pour signaler un objet perdu ou trouvé</li>
          </ul>
        </div>
      </aside>
    </section>
  `,
})
export class AuthForm {
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly auth = inject(AuthService);
  private readonly destroyRef = inject(DestroyRef);
  protected readonly register = this.route.snapshot.data['register'] === true;
  protected readonly sessionNotice = toSignal(this.route.queryParamMap.pipe(map(params => {
    switch (params.get('session')) {
      case 'expiree': return 'Votre session a expiré ou a pris fin. Reconnectez-vous pour continuer.';
      case 'indisponible': return 'Impossible de vérifier la session. Vous pouvez réessayer de vous connecter.';
      case 'deconnexion-locale': return 'La session a été fermée dans ce navigateur. Sa révocation sur le serveur n’a pas pu être confirmée.';
      case 'inscription': return 'Si votre inscription a abouti, un lien de vérification vous a été envoyé. Connectez-vous pour continuer.';
      case 'inscription-sans-email': return 'Si votre inscription a abouti, vous pouvez maintenant vous connecter.';
      default: return '';
    }
  })));
  protected readonly loading = signal(false);
  protected readonly passwordVisible = signal(false);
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
      next: result => {
        this.password.reset();
        if ('accepted' in result) {
          void this.router.navigate(['/connexion'], {
            queryParams: { session: result.emailVerificationAvailable ? 'inscription' : 'inscription-sans-email' }, replaceUrl: true,
          });
          return;
        }
        const returnTo = loginReturnUrl(this.route.snapshot.queryParamMap.get('returnTo'));
        void this.router.navigateByUrl(returnTo ?? '/tableau-de-bord', { replaceUrl: true });
      },
      error: (error: HttpErrorResponse) => this.error.set(authErrorMessage(error)),
    });
  }
}
