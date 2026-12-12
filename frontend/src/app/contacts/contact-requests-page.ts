
import { afterNextRender, Component, DestroyRef, ElementRef, Injector, inject, signal, viewChild } from '@angular/core';
import { rxResource, takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { RouterLink } from '@angular/router';
import { finalize } from 'rxjs';
import { redirectOnSessionEnd } from '../auth.guard';
import { AuthService, type Account } from '../auth.service';
import { FrDay, Icon, SpaceNav, StatusChip } from '../ui';
import { ContactApi, contactError, statusLabels, statusTones, type Decision, type Direction } from './contact-api';

const actionLabels: Record<Decision, string> = { accept: 'Accepter', reject: 'Refuser', cancel: 'Annuler la demande' };
@Component({
  imports: [FrDay, RouterLink, Icon, SpaceNav, StatusChip],
  template: `
    <section class="page wrap listing-page contact-page" aria-labelledby="contact-title">
      <fb-space-nav />
      <header class="page-head">
        <div>
          <h1 id="contact-title">Demandes de contact</h1>
          <p>Échangez en privé. Votre adresse e-mail n’est partagée qu’avec votre accord explicite.</p>
        </div>
        <div class="segmented" role="group" aria-label="Afficher les demandes">
          <button type="button" [attr.aria-pressed]="direction() === 'incoming'" (click)="show('incoming')">Reçues</button>
          <button type="button" [attr.aria-pressed]="direction() === 'outgoing'" (click)="show('outgoing')">Envoyées</button>
        </div>
      </header>
      @if (notice()) { <p class="feedback success" role="status">{{ notice() }}</p> }
      <div class="contact-grid">
        <section class="panel contact-panel contact-list-panel" [attr.aria-label]="direction() === 'incoming' ? 'Demandes reçues' : 'Demandes envoyées'">
          @if (requests.isLoading()) {
            <p class="visually-hidden" role="status">Chargement des demandes…</p>
            <div class="contact-skeleton" aria-hidden="true">
              @for (_ of [0, 1, 2]; track $index) { <div class="skeleton contact-skeleton-row"></div> }
            </div>
          } @else if (requests.error()) {
            <div class="state error">
              <span class="state-mark"><fb-icon name="alert" /></span>
              <p class="feedback error" role="alert">{{ message(requests.error()) }}</p>
              <div class="listing-controls">
                <button type="button" class="button secondary small" (click)="requests.reload()"><fb-icon name="refresh" /> Réessayer</button>
                <a class="button ghost small" routerLink="/profil">Mon profil</a>
              </div>
            </div>
          } @else {
            <ul class="contact-list">
              @for (request of requests.value()?.requests; track request.id) {
                <li>
                  <button type="button" class="contact-row" [attr.aria-pressed]="request.id === selected()"
                    (click)="select(request.id)">
                    <span class="contact-row-top">
                      <fb-status-chip [label]="labels[request.status]" [tone]="tones[request.status]" />
                      <span class="muted tabular">{{ request.createdAt | frDay }}</span>
                    </span>
                    <span class="contact-row-title">{{ (direction() === 'incoming' ? request.sourceTitle : request.targetTitle) ?? 'Annonce supprimée' }}</span>
                    <span class="contact-row-sub">{{ direction() === 'incoming' ? 'Pour votre annonce' : 'Depuis votre annonce' }} « {{ (direction() === 'incoming' ? request.targetTitle : request.sourceTitle) ?? 'supprimée' }} »</span>
                  </button>
                </li>
              } @empty {
                <li class="contact-empty">
                  <span class="state-mark"><fb-icon [name]="direction() === 'incoming' ? 'inbox' : 'send'" /></span>
                  <p>{{ direction() === 'incoming' ? 'Aucune demande reçue.' : 'Aucune demande envoyée.' }}</p>
                  <p class="muted">{{ direction() === 'incoming' ? 'Elles apparaîtront ici lorsqu’une personne pensera reconnaître votre objet.' : 'Depuis une annonce ou vos rapprochements, utilisez « Demander un contact ».' }}</p>
                </li>
              }
            </ul>
            @if (before() || requests.value()?.next) {
              <div class="listing-controls contact-pages">
                @if (before()) { <button type="button" class="button secondary small" (click)="page()"><fb-icon name="arrow-left" /> Première page</button> }
                @if (requests.value()?.next; as next) { <button type="button" class="button secondary small" (click)="page(next)">Page suivante <fb-icon name="arrow" /></button> }
              </div>
            }
          }
        </section>

        <section #detailPanel class="panel contact-panel contact-detail" aria-label="Détail de la demande" [attr.aria-busy]="detail.isLoading()" tabindex="-1">
          @if (detail.isLoading()) {
            <p class="visually-hidden" role="status">Chargement du détail…</p>
            <div class="contact-skeleton" aria-hidden="true">
              <div class="skeleton skeleton-line title"></div><div class="skeleton skeleton-line"></div><div class="skeleton contact-skeleton-block"></div>
            </div>
          } @else if (detail.error()) {
            <div class="state error">
              <span class="state-mark"><fb-icon name="alert" /></span>
              <p class="feedback error" role="alert">{{ message(detail.error()) }}</p>
              <button type="button" class="button secondary small" (click)="detail.reload()"><fb-icon name="refresh" /> Réessayer</button>
            </div>
          } @else if (detail.value(); as request) {
            <header class="contact-detail-head">
              <fb-status-chip [label]="labels[request.status]" [tone]="tones[request.status]" />
              <h2>{{ labels[request.status] }}</h2>
              <p class="muted">{{ request.direction === 'incoming' ? 'Reçue le' : 'Envoyée le' }} {{ request.createdAt | frDay }}</p>
            </header>
            <dl class="contact-facts">
              <div><dt>Annonce de l’expéditeur</dt><dd>{{ request.sourceTitle ?? 'Annonce supprimée' }}</dd></div>
              <span class="contact-facts-link" aria-hidden="true"><fb-icon name="mark" /></span>
              <div><dt>Annonce du destinataire</dt><dd>{{ request.targetTitle ?? 'Annonce supprimée' }}</dd></div>
            </dl>
            <section class="contact-block">
              <h3>Message</h3>
              <p class="contact-text">{{ request.message }}</p>
            </section>
            @if (request.evidence) {
              <section class="contact-block contact-evidence">
                <h3><fb-icon name="lock" /> Indice de propriété</h3>
                <p class="muted contact-block-note">Visible uniquement par les deux participants.</p>
                <p class="contact-text">{{ request.evidence }}</p>
              </section>
            }
            @if (request.status === 'ACCEPTED') {
              @if (request.listingsUnavailable) {
                <p class="info-panel"><fb-icon name="lock" /> <span>Les coordonnées ne sont plus accessibles après la clôture ou la suppression d’une annonce.</span></p>
              } @else {
                @if (request.sharedEmail) {
                  <div class="contact-shared">
                    <span class="icon-tile success-tile"><fb-icon name="mail" /></span>
                    <p>Adresse e-mail partagée par l’autre participant<br /><strong>{{ request.sharedEmail }}</strong></p>
                    <a class="button secondary small" [href]="'mailto:' + request.sharedEmail">Écrire un e-mail</a>
                  </div>
                }
                @if (request.sharingOwnEmail) { <p class="info-panel"><fb-icon name="check" /> <span>Vous avez partagé votre adresse e-mail avec l’autre participant.</span></p> }
                @if (!request.sharedEmail && !request.sharingOwnEmail) {
                  <p class="info-panel"><fb-icon name="lock" /> <span>Aucune adresse e-mail n’a été partagée. L’acceptation seule ne permet pas de poursuivre la conversation.</span></p>
                }
              }
            } @else if (request.cancellation === 'LISTING_UNAVAILABLE') {
              <p class="info-panel"><fb-icon name="x" /> <span>La demande a été annulée car une annonce a été clôturée ou supprimée.</span></p>
            } @else if (request.status === 'PENDING') {
              <div class="contact-decision">
                <p class="muted">{{ request.direction === 'incoming' ? 'Vous pourrez choisir de partager ou non votre adresse e-mail en acceptant.' : 'En attente de la réponse du destinataire.' }}</p>
                <div class="listing-controls">
                  @if (request.direction === 'incoming') {
                    <button class="button primary" type="button" (click)="confirm(request.id, 'accept')">Accepter</button>
                    <button class="button secondary" type="button" (click)="confirm(request.id, 'reject')">Refuser</button>
                  } @else {
                    <button class="button secondary" type="button" (click)="confirm(request.id, 'cancel')">Annuler la demande</button>
                  }
                </div>
              </div>
            } @else {
              <p class="muted contact-closed">Cette demande est close. Aucune coordonnée n’a été partagée.</p>
            }
          } @else {
            <div class="state contact-placeholder">
              <span class="state-mark"><fb-icon name="mark" /></span>
              <p>Sélectionnez une demande pour en consulter le détail.</p>
            </div>
          }
        </section>
      </div>
      <dialog #dialog class="listing-dialog contact-dialog" aria-labelledby="contact-action-title"
        (cancel)="escape($event)" (close)="decision.set(null)">
        @if (decision(); as draft) {
          <div class="dialog-body">
            <h2 id="contact-action-title">{{ actions[draft.action] }} ?</h2>
            <form class="contact-form" (submit)="decide($event)">
              @if (draft.action === 'accept') {
                <label class="contact-consent">
                  <input #consent type="checkbox" [checked]="share()" (change)="share.set(consent.checked)" />
                  <span>J’accepte de partager <strong>{{ draft.account.email }}</strong> avec l’expéditeur de cette demande lorsque je confirme l’acceptation.</span>
                </label>
                <p class="muted">Vous pouvez accepter sans partager votre adresse. Si personne ne la partage, la conversation ne pourra pas se poursuivre.</p>
              } @else {
                <p class="muted">Cette décision est définitive.</p>
              }
              @if (error()) { <p class="feedback error" role="alert">{{ error() }}</p> }
              <div class="dialog-actions">
                <button type="button" class="button secondary" autofocus [disabled]="saving()" (click)="dialog.close()">Retour</button>
                <button type="submit" class="button" [class.primary]="draft.action === 'accept'" [class.listing-danger]="draft.action !== 'accept'"
                  [disabled]="saving()" [attr.aria-busy]="saving()">{{ saving() ? 'Traitement…' : 'Confirmer' }}</button>
              </div>
            </form>
          </div>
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

  private readonly detailPanel = viewChild.required<ElementRef<HTMLElement>>('detailPanel');
  protected readonly tones = statusTones;

  constructor() { redirectOnSessionEnd(); }

  /** On a single-column layout, bring the detail into view after a selection. */
  protected select(id: string) {
    this.selected.set(id);
    const view = this.detailPanel().nativeElement.ownerDocument.defaultView;
    if (!view?.matchMedia?.('(max-width: 47.99rem)').matches) return;
    afterNextRender(() => {
      const panel = this.detailPanel().nativeElement;
      const quiet = view.matchMedia('(prefers-reduced-motion: reduce)').matches;
      panel.scrollIntoView?.({ behavior: quiet ? 'auto' : 'smooth', block: 'start' });
      panel.focus({ preventScroll: true });
    }, { injector: this.injector });
  }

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
