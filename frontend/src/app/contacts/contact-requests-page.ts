import { DatePipe } from '@angular/common';
import { afterNextRender, Component, DestroyRef, ElementRef, Injector, inject, signal, viewChild } from '@angular/core';
import { rxResource, takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { RouterLink } from '@angular/router';
import { finalize } from 'rxjs';
import { redirectOnSessionEnd } from '../auth.guard';
import { AuthService, type Account } from '../auth.service';
import { ContactApi, contactError, statusLabels, type Decision, type Direction } from './contact-api';

const actionLabels: Record<Decision, string> = { accept: 'Accepter', reject: 'Refuser', cancel: 'Annuler la demande' };
@Component({
  imports: [DatePipe, RouterLink],
  template: `
    <section class="listing-page wrap contact-page" aria-labelledby="contact-title">
      <a class="listing-back" routerLink="/tableau-de-bord">Mon espace</a>
      <h1 id="contact-title">Demandes de contact</h1>
      <div class="listing-controls" role="group" aria-label="Afficher les demandes">
        <button type="button" class="button secondary" [attr.aria-pressed]="direction() === 'incoming'" (click)="show('incoming')">Reçues</button>
        <button type="button" class="button secondary" [attr.aria-pressed]="direction() === 'outgoing'" (click)="show('outgoing')">Envoyées</button>
      </div>
      @if (notice()) { <p class="feedback" role="status">{{ notice() }}</p> }
      <div class="contact-grid">
        <section class="panel contact-panel" [attr.aria-label]="direction() === 'incoming' ? 'Demandes reçues' : 'Demandes envoyées'">
          @if (requests.isLoading()) {
            <p role="status">Chargement des demandes…</p>
          } @else if (requests.error()) {
            <p class="feedback error" role="alert">{{ message(requests.error()) }}</p>
            <div class="listing-controls">
              <button type="button" class="button secondary" (click)="requests.reload()">Réessayer</button>
              <a class="button secondary" routerLink="/profil">Mon profil</a>
            </div>
          } @else {
            <ul class="contact-list">
              @for (request of requests.value()?.requests; track request.id) {
                <li>
                  <button type="button" class="button secondary contact-row" [attr.aria-pressed]="request.id === selected()"
                    (click)="selected.set(request.id)">
                    <span>{{ (direction() === 'incoming' ? request.sourceTitle : request.targetTitle) ?? 'Annonce supprimée' }}</span>
                    <small>{{ labels[request.status] }} · {{ request.createdAt | date:'dd/MM/yyyy' }}</small>
                  </button>
                </li>
              } @empty {
                <li>{{ direction() === 'incoming' ? 'Aucune demande reçue.' : 'Aucune demande envoyée.' }}</li>
              }
            </ul>
            @if (before() || requests.value()?.next) {
              <div class="listing-controls">
                @if (before()) { <button type="button" class="button secondary" (click)="page()">Première page</button> }
                @if (requests.value()?.next; as next) { <button type="button" class="button secondary" (click)="page(next)">Page suivante</button> }
              </div>
            }
          }
        </section>

        <section class="panel contact-panel" aria-label="Détail de la demande" [attr.aria-busy]="detail.isLoading()">
          @if (detail.isLoading()) {
            <p role="status">Chargement du détail…</p>
          } @else if (detail.error()) {
            <p class="feedback error" role="alert">{{ message(detail.error()) }}</p>
            <button type="button" class="button secondary" (click)="detail.reload()">Réessayer</button>
          } @else if (detail.value(); as request) {
            <h2>{{ labels[request.status] }}</h2>
            <dl class="contact-facts">
              <div><dt>Annonce de l’expéditeur</dt><dd>{{ request.sourceTitle ?? 'Annonce supprimée' }}</dd></div>
              <div><dt>Annonce du destinataire</dt><dd>{{ request.targetTitle ?? 'Annonce supprimée' }}</dd></div>
            </dl>
            <h3>Message</h3>
            <p class="contact-text">{{ request.message }}</p>
            @if (request.evidence) {
              <h3>Indice de propriété</h3><p class="contact-text">{{ request.evidence }}</p>
            }
            @if (request.status === 'ACCEPTED') {
              @if (request.listingsUnavailable) {
                <p>Les coordonnées ne sont plus accessibles après la clôture ou la suppression d’une annonce.</p>
              } @else {
                @if (request.sharedEmail) {
                  <p>Adresse e-mail partagée par l’autre participant<br /><strong>{{ request.sharedEmail }}</strong></p>
                }
                @if (request.sharingOwnEmail) { <p>Vous avez partagé votre adresse e-mail avec l’autre participant.</p> }
                @if (!request.sharedEmail && !request.sharingOwnEmail) {
                  <p>Aucune adresse e-mail n’a été partagée. L’acceptation seule ne permet pas de poursuivre la conversation.</p>
                }
              }
            } @else if (request.cancellation === 'LISTING_UNAVAILABLE') {
              <p>La demande a été annulée car une annonce a été clôturée ou supprimée.</p>
            } @else if (request.status === 'PENDING') {
              <div class="listing-controls">
                @if (request.direction === 'incoming') {
                  <button class="button primary" type="button" (click)="confirm(request.id, 'accept')">Accepter</button>
                  <button class="button secondary" type="button" (click)="confirm(request.id, 'reject')">Refuser</button>
                } @else {
                  <button class="button secondary" type="button" (click)="confirm(request.id, 'cancel')">Annuler la demande</button>
                }
              </div>
            }
          } @else {
            <p>Sélectionnez une demande pour en consulter le détail.</p>
          }
        </section>
      </div>
      <dialog #dialog class="listing-dialog panel contact-dialog" aria-labelledby="contact-action-title"
        (cancel)="escape($event)" (close)="decision.set(null)">
        @if (decision(); as draft) {
          <h2 id="contact-action-title">{{ actions[draft.action] }} ?</h2>
          <form class="contact-form" (submit)="decide($event)">
            @if (draft.action === 'accept') {
              <label class="contact-consent">
                <input #consent type="checkbox" [checked]="share()" (change)="share.set(consent.checked)" />
                <span>J’accepte de partager <strong>{{ draft.account.email }}</strong> avec l’expéditeur de cette demande lorsque je confirme l’acceptation.</span>
              </label>
              <p class="muted">Vous pouvez accepter sans partager votre adresse. Si personne ne la partage, aucune conversation ne pourra se poursuivre.</p>
            } @else {
              <p>Cette décision est définitive.</p>
            }
            @if (error()) { <p class="feedback error" role="alert">{{ error() }}</p> }
            <div class="listing-controls">
              <button type="button" class="button secondary" autofocus [disabled]="saving()" (click)="dialog.close()">Retour</button>
              <button type="submit" class="button primary" [disabled]="saving()" [attr.aria-busy]="saving()">{{ saving() ? 'Traitement…' : 'Confirmer' }}</button>
            </div>
          </form>
        }
      </dialog>
    </section>
  `,
})
export class ContactRequestsPage {
  private readonly auth = inject(AuthService);
  private readonly api = inject(ContactApi);
  private readonly destroyRef = inject(DestroyRef);
  private readonly injector = inject(Injector);
  private readonly dialog = viewChild.required<ElementRef<HTMLDialogElement>>('dialog');
  protected readonly direction = signal<Direction>('incoming');
  protected readonly before = signal<string | undefined>(undefined);
  protected readonly selected = signal('');
  protected readonly decision = signal<{ id: string; action: Decision; account: Account } | null>(null);
  protected readonly share = signal(false);
  protected readonly saving = signal(false);
  protected readonly error = signal('');
  protected readonly notice = signal('');
  protected readonly labels = statusLabels;
  protected readonly actions = actionLabels;
  protected readonly message = contactError;
  protected readonly requests = rxResource({
    params: () => this.auth.user() ? { account: this.auth.user()!.id, direction: this.direction(), before: this.before() } : undefined,
    stream: ({ params }) => this.api.list(params.direction, params.before),
  });
  protected readonly detail = rxResource({
    params: () => this.auth.user() && this.selected() ? { account: this.auth.user()!.id, id: this.selected() } : undefined,
    stream: ({ params }) => this.api.get(params.id),
  });

  constructor() { redirectOnSessionEnd(); }

  protected show(direction: Direction) {
    if (this.direction() === direction) return;
    this.direction.set(direction);
    this.page();
  }
  protected page(before?: string) {
    this.before.set(before);
    this.selected.set('');
    this.notice.set('');
  }
  protected confirm(id: string, action: Decision) {
    const account = this.auth.user();
    if (!account) return;
    this.share.set(false);
    this.error.set('');
    this.decision.set({ id, action, account });
    afterNextRender(() => this.dialog().nativeElement.showModal(), { injector: this.injector });
  }
  protected escape(event: Event) {
    if (this.saving()) event.preventDefault();
  }
  protected decide(event: Event) {
    event.preventDefault();
    const draft = this.decision();
    if (!draft || this.saving()) return;
    if (draft.account.id !== this.auth.user()?.id || draft.account.email !== this.auth.user()?.email) {
      this.error.set('Le compte ou l’adresse a changé. Rouvrez le formulaire.');
      return;
    }
    this.saving.set(true);
    this.error.set('');
    this.api.decide(draft.id, draft.action, draft.account.id, this.share() ? draft.account.email : undefined)
      .pipe(takeUntilDestroyed(this.destroyRef), finalize(() => this.saving.set(false))).subscribe({
        next: () => {
          this.dialog().nativeElement.close();
          this.notice.set('La demande a été mise à jour.');
          this.refresh();
        },
        error: error => {
          this.error.set(contactError(error));
          this.refresh();
        },
      });
  }
  private refresh() {
    this.requests.reload();
    this.detail.reload();
  }
}
