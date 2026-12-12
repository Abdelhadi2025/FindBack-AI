import { Component, DestroyRef, ElementRef, inject, signal, viewChild } from '@angular/core';
import { rxResource, takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { finalize, forkJoin, map, type Observable } from 'rxjs';
import { redirectOnSessionEnd } from '../auth.guard';
import { AuthService } from '../auth.service';
import { ContactRequestDialog } from '../contacts/contact-request-dialog';
import { Icon } from '../ui';
import { ListingApi, listingError, listingLabel, listingPhotoUrl, type Listing } from './listing-api';
import { ListingPhoto } from './listing-photo';
import { CalendarDate, ListingLoading, ListingTypeBadge } from './listing-ui';

@Component({
  imports: [CalendarDate, RouterLink, Icon, ListingLoading, ListingTypeBadge, ListingPhoto, ContactRequestDialog],
  template: `
    <section class="page wrap listing-page detail-page" aria-label="Détail de l’annonce">
      <a class="back-link" [routerLink]="own ? '/mes-annonces' : '/annonces'"><fb-icon name="arrow-left" /> {{ own ? 'Mes annonces' : 'Toutes les annonces' }}</a>
      @if (notice()) { <p class="feedback success" role="status">{{ notice() }}</p> }
      @if (data.isLoading()) {
        <fb-listing-loading />
      } @else if (data.error()) {
        <div class="panel state error listing-feedback">
          <span class="state-mark"><fb-icon name="alert" /></span>
          <h1>Annonce indisponible</h1>
          <p role="alert">{{ message(data.error()) }}</p>
          <div class="listing-actions">
            <button type="button" class="button secondary" (click)="data.reload()"><fb-icon name="refresh" /> Réessayer</button>
            <a class="button ghost" [routerLink]="own ? '/mes-annonces' : '/annonces'">Retour aux annonces</a>
          </div>
        </div>
      } @else if (data.value(); as loaded) {
        <article class="listing-detail">
          <div class="detail-media">
            <fb-listing-photo class="panel" [source]="photoUrl(loaded.listing, own)" [category]="loaded.listing.category"
              [alt]="'Photo de l’objet : ' + loaded.listing.title" [lazy]="false" />
          </div>
          <div class="listing-detail-body">
            <div class="listing-tags">
              <fb-listing-type [type]="loaded.listing.type" />
              @if (own) {
                <span class="listing-closed">{{ loaded.listing.status === 'CLOSED' ? 'Clôturée' : 'Active' }}</span>
              }
            </div>
            <h1>{{ loaded.listing.title }}</h1>
            <dl class="listing-detail-meta">
              <div><dt><fb-icon name="tag" /> Catégorie</dt><dd>{{ label(loaded.options.categories, loaded.listing.category) }}</dd></div>
              <div><dt><fb-icon name="pin" /> Zone approximative</dt><dd>{{ label(loaded.options.zones, loaded.listing.zoneId) }}</dd></div>
              <div><dt><fb-icon name="calendar" /> {{ loaded.listing.type === 'LOST' ? 'Perdu le' : 'Trouvé le' }}</dt><dd><time [attr.datetime]="loaded.listing.eventDate">{{ loaded.listing.eventDate | calendarDate:'long' }}</time></dd></div>
            </dl>
            <h2 class="section-label">Description</h2>
            <p class="listing-description">{{ loaded.listing.description }}</p>
            @if (own && loaded.listing.privateDetails) {
              <section class="listing-private" aria-labelledby="listing-private-heading">
                <h2 id="listing-private-heading"><fb-icon name="lock" /> Détails privés</h2>
                <p class="listing-private-note">Visibles uniquement par vous. Ils ne sont jamais publiés ni envoyés à l’analyse.</p>
                <p class="listing-description">{{ loaded.listing.privateDetails }}</p>
              </section>
            }
            @if (own) {
              @if (loaded.listing.status === 'CLOSED') {
                <p class="info-panel"><fb-icon name="check" /> <span>Cette annonce est clôturée. Elle n’apparaît plus dans le catalogue public ni dans les rapprochements.</span></p>
              }
              <div class="listing-controls detail-controls">
                @if (loaded.listing.status === 'ACTIVE') {
                  <a class="button primary" [routerLink]="['/mes-annonces', loaded.listing.id, 'rapprochements']"><fb-icon name="scan" /> Voir les rapprochements</a>
                  <a class="button secondary" [routerLink]="['/mes-annonces', loaded.listing.id, 'modifier']"><fb-icon name="edit" /> Modifier</a>
                  <button class="button secondary" type="button" (click)="confirm('close')"><fb-icon name="check" /> Marquer comme résolue</button>
                }
              </div>
              <section class="danger-zone" aria-labelledby="danger-title">
                <div>
                  <h2 id="danger-title">Supprimer l’annonce</h2>
                  <p class="muted">La suppression est définitive et annule les demandes de contact en attente.</p>
                </div>
                <button class="button listing-danger" type="button" (click)="confirm('delete')"><fb-icon name="trash" /> Supprimer l’annonce</button>
              </section>
            } @else if (loaded.listing.status === 'ACTIVE') {
              <div class="contact-listing-action">
                <div>
                  <h2>Vous pensez reconnaître cet objet ?</h2>
                  <p class="muted">Envoyez une demande privée depuis l’une de vos annonces. Votre adresse e-mail n’est partagée qu’avec votre accord.</p>
                </div>
                @if (auth.user()) {
                  <button class="button primary" type="button" (click)="contact.open(loaded.listing)"><fb-icon name="send" /> Demander un contact</button>
                } @else {
                  <a class="button primary" routerLink="/connexion" [queryParams]="{ returnTo: '/annonces/' + loaded.listing.id }">Se connecter pour demander un contact</a>
                }
              </div>
            }
          </div>
        </article>
      }

      <fb-contact-request-dialog #contact />
      @if (own) {
        <dialog #confirmation class="listing-dialog" aria-labelledby="listing-confirm-title" (cancel)="cancel($event)">
          <div class="dialog-body">
            <span class="icon-tile" [class.danger-tile]="action() === 'delete'"><fb-icon [name]="action() === 'delete' ? 'trash' : 'check'" /></span>
            <h2 id="listing-confirm-title">{{ action() === 'delete' ? 'Supprimer cette annonce ?' : 'Clôturer cette annonce ?' }}</h2>
            <p class="muted">{{ action() === 'delete' ? 'Cette suppression est définitive.' : 'L’annonce sera retirée du catalogue public et restera consultable dans votre espace.' }}</p>
            @if (error()) { <p class="feedback error" role="alert">{{ error() }}</p> }
            <div class="dialog-actions">
              <button class="button secondary" type="button" autofocus [disabled]="saving()" (click)="confirmation.close()">Annuler</button>
              <button type="button" class="button" [class.listing-danger]="action() === 'delete'" [class.primary]="action() === 'close'"
                [disabled]="saving()" [attr.aria-busy]="saving()" (click)="execute()">
                {{ saving() ? 'Traitement…' : action() === 'delete' ? 'Confirmer la suppression' : 'Confirmer la clôture' }}
              </button>
            </div>
          </div>
        </dialog>
      }
    </section>
  `,
})
export class ListingDetail {
  private readonly route = inject(ActivatedRoute);
  private readonly api = inject(ListingApi);
  private readonly router = inject(Router);
  private readonly destroyRef = inject(DestroyRef);
  protected readonly auth = inject(AuthService);
  private readonly dialog = viewChild.required<ElementRef<HTMLDialogElement>>('confirmation');
  private readonly id = toSignal(this.route.paramMap.pipe(map(params => params.get('id')!)), {
    initialValue: this.route.snapshot.paramMap.get('id')!,
  });
  protected readonly own = this.route.snapshot.data['own'] === true;
  protected readonly data = rxResource({
    params: () => this.id(),
    stream: ({ params }) => forkJoin({ listing: this.api.get(params, this.own), options: this.api.options }),
  });
  protected readonly action = signal<'close' | 'delete'>('close');
  protected readonly saving = signal(false);
  protected readonly error = signal('');
  protected readonly notice = signal(this.own ? this.api.takeNotice() : '');
  protected readonly label = listingLabel;
  protected readonly photoUrl = listingPhotoUrl;
  protected readonly message = listingError;

  constructor() {
    if (this.own) redirectOnSessionEnd();
  }

  protected confirm(action: 'close' | 'delete') {
    this.error.set('');
    this.action.set(action);
    this.dialog().nativeElement.showModal();
  }
  protected cancel(event: Event) {
    if (this.saving()) event.preventDefault();
  }
  protected execute() {
    if (this.saving()) return;
    this.error.set('');
    this.saving.set(true);
    const removing = this.action() === 'delete';
    const request: Observable<Listing | void> = removing ? this.api.remove(this.id()) : this.api.close(this.id());
    request.pipe(
      takeUntilDestroyed(this.destroyRef),
      finalize(() => this.saving.set(false)),
    ).subscribe({
      next: updated => {
        this.dialog().nativeElement.close();
        if (updated) {
          this.data.update(current => current && ({ ...current, listing: updated }));
          this.notice.set('Votre annonce a été clôturée.');
        } else {
          this.api.notice.set('Votre annonce a été supprimée.');
          void this.router.navigateByUrl('/mes-annonces', { replaceUrl: true });
        }
      },
      error: error => this.error.set(listingError(error)),
    });
  }
}
