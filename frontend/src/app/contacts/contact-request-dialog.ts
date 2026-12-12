import { Component, DestroyRef, ElementRef, inject, signal, viewChild } from '@angular/core';
import { rxResource, takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { RouterLink } from '@angular/router';
import { finalize, of } from 'rxjs';
import { AuthService, type Account } from '../auth.service';
import { ContactApi, contactError, type ContactSource } from './contact-api';

@Component({
  selector: 'fb-contact-request-dialog',
  imports: [RouterLink],
  template: `
    <dialog #dialog class="listing-dialog panel contact-dialog" aria-label="Demander un contact" (cancel)="escape($event)" (close)="reset()">
      <h2>Demander un contact</h2>
      <p class="muted">{{ draft()?.target?.title }}</p>
      @if (sent()) {
        <p class="feedback" role="status">Demande envoyée.</p>
        <a class="button primary" routerLink="/demandes-de-contact" (click)="dialog.close()">Voir mes demandes</a>
      } @else if (options.isLoading()) {
        <p role="status">Recherche de vos annonces compatibles…</p>
      } @else if (options.error()) {
        <p role="alert">{{ message(options.error()) }}</p>
        <button type="button" class="button secondary" (click)="options.reload()">Réessayer</button>
      } @else if (options.value()?.sources?.length) {
        <form class="contact-form" (submit)="submit($event, source.value, note.value, evidence.value, share.checked)">
          <label class="field">Votre annonce
            <select #source required>
              @if (options.value()!.sources.length > 1) { <option value="">Choisir une annonce</option> }
              @for (item of options.value()!.sources; track item.id) { <option [value]="item.id">{{ item.title }}</option> }
            </select>
          </label>
          <p id="contact-message-help" class="muted">Le destinataire recevra le message et les indices dès l’envoi. Évitez les informations personnelles sensibles, comme une adresse, un numéro de téléphone ou un document d’identité.</p>
          <label class="field">Message (500 caractères maximum)
            <textarea #note required maxlength="500" rows="3" aria-describedby="contact-message-help"></textarea>
          </label>
          <label class="field">Indice de propriété (facultatif, 300 caractères maximum)
            <textarea #evidence maxlength="300" rows="2" aria-describedby="contact-message-help"></textarea>
          </label>
          <label class="contact-consent">
            <input #share type="checkbox" />
            <span>J’accepte de partager <strong>{{ draft()?.account?.email }}</strong> avec le destinataire de cette demande, uniquement s’il l’accepte.</span>
          </label>
          <p class="muted">Si personne ne partage son e-mail, l’acceptation seule ne permet pas de poursuivre la conversation.</p>
          @if (error()) { <p class="feedback error" role="alert">{{ error() }}</p> }
          <button type="submit" class="button primary" [disabled]="saving()" [attr.aria-busy]="saving()">{{ saving() ? 'Envoi…' : 'Envoyer la demande' }}</button>
        </form>
      } @else {
        <p>Vous n’avez aucune annonce active compatible.</p>
        <a class="button primary" routerLink="/publier" (click)="dialog.close()">Publier une annonce</a>
      }
      <button type="button" class="button secondary contact-close" autofocus [disabled]="saving()" (click)="dialog.close()">Fermer</button>
    </dialog>
  `,
})
export class ContactRequestDialog {
  private readonly api = inject(ContactApi);
  private readonly auth = inject(AuthService);
  private readonly destroyRef = inject(DestroyRef);
  private readonly dialog = viewChild.required<ElementRef<HTMLDialogElement>>('dialog');
  protected readonly draft = signal<{ target: ContactSource; source?: ContactSource; account: Account } | null>(null);
  protected readonly options = rxResource({
    params: () => this.draft() ?? undefined,
    stream: ({ params }) => params.source ? of({ sources: [params.source] }) : this.api.sources(params.target.id),
  });
  protected readonly saving = signal(false);
  protected readonly sent = signal(false);
  protected readonly error = signal('');
  protected readonly message = contactError;

  open(target: ContactSource, source?: ContactSource) {
    const account = this.auth.user();
    if (!account || this.dialog().nativeElement.open) return;
    this.reset();
    this.draft.set({ target, source, account });
    this.dialog().nativeElement.showModal();
  }
  protected reset() {
    this.draft.set(null);
    this.sent.set(false);
    this.error.set('');
  }
  protected escape(event: Event) {
    if (this.saving()) event.preventDefault();
  }
  protected submit(event: Event, source: string, message: string, evidence: string, share: boolean) {
    event.preventDefault();
    const draft = this.draft();
    if (!draft || this.saving()) return;
    const { target, account } = draft;
    if (account.id !== this.auth.user()?.id || account.email !== this.auth.user()?.email) {
      this.error.set('Le compte ou l’adresse a changé. Rouvrez le formulaire.');
      return;
    }
    if (!message.trim()) {
      this.error.set('Saisissez un court message.');
      return;
    }
    this.error.set('');
    this.saving.set(true);
    this.api.send({ accountId: account.id, targetListing: target.id, sourceListing: source, message, evidence,
      ...(share && { shareEmail: account.email }) }).pipe(takeUntilDestroyed(this.destroyRef),
      finalize(() => this.saving.set(false))).subscribe({
        next: () => this.sent.set(true),
        error: error => this.error.set(contactError(error)),
      });
  }
}
