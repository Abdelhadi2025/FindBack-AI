import { HttpErrorResponse } from '@angular/common/http';
import { Component, DestroyRef, ElementRef, afterNextRender, inject, input, output, signal, viewChild } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormControl, ReactiveFormsModule, Validators } from '@angular/forms';
import { finalize } from 'rxjs';
import { AuthService, authErrorMessage, type Account } from '../auth.service';

@Component({
  selector: 'fb-listing-reauth',
  imports: [ReactiveFormsModule],
  template: `
    <form class="panel listing-form" aria-labelledby="listing-reauth-title" (submit)="submit($event)">
      <div>
        <h2 id="listing-reauth-title">Reconnectez-vous pour enregistrer</h2>
        <p class="muted" role="status">Votre session a pris fin. Vos saisies restent dans ce formulaire tant que cette page est ouverte.</p>
      </div>
      <div class="field">
        <label for="listing-reauth-password">Mot de passe de {{ account().email }}</label>
        <input #passwordInput id="listing-reauth-password" type="password" autocomplete="current-password"
          [formControl]="password" required [attr.aria-describedby]="error() ? 'listing-reauth-error' : null">
      </div>
      @if (error()) { <p class="feedback error" id="listing-reauth-error" role="alert">{{ error() }}</p> }
      <div><button class="button primary" type="submit" [disabled]="loading()" [attr.aria-busy]="loading()">
        {{ loading() ? 'Connexion en cours…' : 'Me reconnecter' }}
      </button></div>
    </form>
  `,
})
export class ListingReauth {
  readonly account = input.required<Account>();
  readonly restored = output();
  private readonly auth = inject(AuthService);
  private readonly destroyRef = inject(DestroyRef);
  private readonly passwordInput = viewChild.required<ElementRef<HTMLInputElement>>('passwordInput');
  protected readonly password = new FormControl('', { nonNullable: true, validators: Validators.required });
  protected readonly loading = signal(false);
  protected readonly error = signal('');

  constructor() {
    afterNextRender(() => this.passwordInput().nativeElement.focus());
  }

  protected submit(event: Event) {
    event.preventDefault();
    if (this.loading() || this.password.invalid) return;
    const { email, id } = this.account();
    const password = this.password.value;
    this.password.reset();
    this.error.set('');
    this.loading.set(true);
    this.auth.authenticate('login', { email, password }, id).pipe(
      takeUntilDestroyed(this.destroyRef),
      finalize(() => this.loading.set(false)),
    ).subscribe({
      next: () => this.restored.emit(),
      error: (error: HttpErrorResponse) => this.error.set(authErrorMessage(error)),
    });
  }
}
