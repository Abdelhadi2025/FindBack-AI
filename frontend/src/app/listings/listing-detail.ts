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
    <section class="listing-page listing-editor wrap" aria-label="Détail de l’annonce">
      <a class="listing-back" [routerLink]="own ? '/mes-annonces' : '/annonces'">{{ own ? 'Mes annonces' : 'Toutes les annonces' }}</a>
      @if (notice()) { <p class="feedback" role="status">{{ notice() }}</p> }
      @if (data.isLoading()) {
        <fb-listing-loading />
      } @else if (data.error()) {
        <div class="panel listing-feedback">
          <h1>Annonce indisponible</h1>
          <p role="alert">{{ message(data.error()) }}</p>
          <button type="button" class="button secondary" (click)="data.reload()">Réessayer</button>
        </div>
      } @else if (data.value(); as loaded) {
        <article class="panel listing-detail">
          <fb-listing-photo [source]="photoUrl(loaded.listing, own)" [alt]="'Photo de l’objet : ' + loaded.listing.title" [lazy]="false" />
          <div class="listing-detail-body">
            <div class="listing-tags">
              <fb-listing-type [type]="loaded.listing.type" />
              @if (own) {
                <span class="listing-closed">{{ loaded.listing.status === 'CLOSED' ? 'Clôturée' : 'Active' }}</span>
              }
            </div>
            <h1>{{ loaded.listing.title }}</h1>
            <dl class="listing-detail-meta">
              <div><dt>Catégorie</dt><dd>{{ label(loaded.options.categories, loaded.listing.category) }}</dd></div>
              <div><dt>Zone approximative</dt><dd>{{ label(loaded.options.zones, loaded.listing.zoneId) }}</dd></div>
              <div><dt>Date de l’événement</dt><dd><time [attr.datetime]="loaded.listing.eventDate">{{ loaded.listing.eventDate | calendarDate }}</time></dd></div>
            </dl>
            <h2>Description</h2>
            <p class="listing-description">{{ loaded.listing.description }}</p>
            @if (own && loaded.listing.privateDetails) {
              <section class="listing-private" aria-labelledby="listing-private-heading">
                <h2 id="listing-private-heading"><fb-icon name="lock" /> Détails privés</h2>
                <p class="listing-description">{{ loaded.listing.privateDetails }}</p>
              </section>
            }
            @if (own) {
              <div class="listing-controls">
                @if (loaded.listing.status === 'ACTIVE') {
                  <a class="button primary" [routerLink]="['/mes-annonces', loaded.listing.id, 'rapprochements']">Voir les rapprochements</a>
                  <a class="button secondary" [routerLink]="['/mes-annonces', loaded.listing.id, 'modifier']">Modifier</a>
                }
                @if (loaded.listing.status === 'ACTIVE') {
                  <button class="button secondary" type="button" (click)="confirm('close')">Marquer comme résolue</button>
                }
                <button class="button listing-danger" type="button" (click)="confirm('delete')">Supprimer l’annonce</button>
              </div>
            } @else if (loaded.listing.status === 'ACTIVE') {
              <div class="contact-listing-action">
                @if (auth.user()) {
                  <button class="button primary" type="button" (click)="contact.open(loaded.listing)">Demander un contact</button>
                } @else {
                  <a class="button secondary" routerLink="/connexion" [queryParams]="{ returnTo: '/annonces/' + loaded.listing.id }">Se connecter pour demander un contact</a>
                }
              </div>
            }
          </div>
        </article>
      }

      <fb-contact-request-dialog #contact />
      @if (own) {
        <dialog #confirmation class="listing-dialog panel" aria-labelledby="listing-confirm-title" (cancel)="cancel($event)">
          <h2 id="listing-confirm-title">{{ action() === 'delete' ? 'Supprimer cette annonce ?' : 'Clôturer cette annonce ?' }}</h2>
          <p>{{ action() === 'delete' ? 'Cette suppression est définitive.' : 'L’annonce sera retirée du catalogue public et restera dans votre espace.' }}</p>
          @if (error()) { <p class="feedback error" role="alert">{{ error() }}</p> }
          <div class="listing-controls">
            <button class="button secondary" type="button" autofocus [disabled]="saving()" (click)="confirmation.close()">Annuler</button>
            <button type="button" class="button" [class.listing-danger]="action() === 'delete'" [class.primary]="action() === 'close'"
              [disabled]="saving()" [attr.aria-busy]="saving()" (click)="execute()">
              {{ saving() ? 'Traitement…' : action() === 'delete' ? 'Confirmer la suppression' : 'Confirmer la clôture' }}
            </button>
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
