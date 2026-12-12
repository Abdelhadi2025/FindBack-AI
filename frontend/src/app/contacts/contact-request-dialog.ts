import { Component, DestroyRef, ElementRef, inject, signal, viewChild } from '@angular/core';
import { rxResource, takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { RouterLink } from '@angular/router';
import { finalize, of } from 'rxjs';
import { AuthService, type Account } from '../auth.service';
import { Icon } from '../ui';
import { ContactApi, contactError, type ContactSource } from './contact-api';

@Component({
  selector: 'fb-contact-request-dialog',
  imports: [RouterLink, Icon],
  template: `
    <dialog #dialog class="listing-dialog contact-dialog" aria-labelledby="contact-request-title" (cancel)="escape($event)" (close)="reset()">
      <div class="dialog-body">
        <span class="icon-tile"><fb-icon name="send" /></span>
        <h2 id="contact-request-title">Demander un contact</h2>
        <p class="muted">{{ draft()?.target?.title }}</p>
        @if (sent()) {
          <p class="feedback success" role="status">Demande envoyée. Suivez la réponse dans vos demandes envoyées.</p>
          <div class="dialog-actions">
            <button type="button" class="button secondary" autofocus (click)="dialog.close()">Fermer</button>
            <a class="button primary" routerLink="/demandes-de-contact" (click)="dialog.close()">Voir mes demandes</a>
          </div>
        } @else if (options.isLoading()) {
          <p class="contact-dialog-state" role="status"><span class="spinner" aria-hidden="true"></span> Recherche de vos annonces compatibles…</p>
          <div class="dialog-actions"><button type="button" class="button secondary" autofocus (click)="dialog.close()">Fermer</button></div>
        } @else if (options.error()) {
          <p class="feedback error" role="alert">{{ message(options.error()) }}</p>
          <div class="dialog-actions">
            <button type="button" class="button secondary" autofocus (click)="dialog.close()">Fermer</button>
            <button type="button" class="button primary" (click)="options.reload()"><fb-icon name="refresh" /> Réessayer</button>
          </div>
        } @else if (options.value()?.sources?.length) {
          <form class="contact-form" (submit)="submit($event, source.value, note.value, evidence.value, share.checked)">
            <div class="field">
              <label for="contact-source">Votre annonce</label>
              <select #source id="contact-source" required>
                @if (options.value()!.sources.length > 1) { <option value="">Choisir une annonce</option> }
                @for (item of options.value()!.sources; track item.id) { <option [value]="item.id">{{ item.title }}</option> }
              </select>
            </div>
            <p id="contact-message-help" class="info-panel"><fb-icon name="shield" /> <span>Le destinataire recevra le message et l’indice dès l’envoi. Évitez les informations personnelles sensibles, comme une adresse, un numéro de téléphone ou un document d’identité.</span></p>
            <div class="field">
              <label for="contact-message">Message <span class="muted">(500 caractères maximum)</span></label>
              <textarea #note id="contact-message" required maxlength="500" rows="3" aria-describedby="contact-message-help"></textarea>
            </div>
            <div class="field">
              <label for="contact-evidence">Indice de propriété <span class="muted">(facultatif, 300 caractères maximum)</span></label>
              <textarea #evidence id="contact-evidence" maxlength="300" rows="2" aria-describedby="contact-message-help contact-evidence-help"></textarea>
              <p class="muted hint" id="contact-evidence-help">Un détail que seul le propriétaire connaît. Il reste visible uniquement par vous deux.</p>
            </div>
            <label class="contact-consent">
              <input #share type="checkbox" />
              <span>J’accepte de partager <strong>{{ draft()?.account?.email }}</strong> avec le destinataire de cette demande, uniquement s’il l’accepte.</span>
            </label>
            <p class="muted hint">Si personne ne partage son adresse e-mail, l’acceptation seule ne permet pas de poursuivre la conversation.</p>
            @if (error()) { <p class="feedback error" role="alert">{{ error() }}</p> }
            <div class="dialog-actions">
              <button type="button" class="button secondary" autofocus [disabled]="saving()" (click)="dialog.close()">Fermer</button>
              <button type="submit" class="button primary" [disabled]="saving()" [attr.aria-busy]="saving()"><fb-icon name="send" /> {{ saving() ? 'Envoi…' : 'Envoyer la demande' }}</button>
            </div>
          </form>
        } @else {
          <p class="info-panel"><fb-icon name="layers" /> <span>Vous n’avez aucune annonce active compatible. Une demande part de l’une de vos annonces actives de type opposé, avec des dates cohérentes : l’objet est trouvé le jour de la perte ou après.</span></p>
          <div class="dialog-actions">
            <button type="button" class="button secondary" autofocus (click)="dialog.close()">Fermer</button>
            <a class="button primary" routerLink="/publier" (click)="dialog.close()"><fb-icon name="plus" /> Publier une annonce</a>
          </div>
        }
      </div>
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
