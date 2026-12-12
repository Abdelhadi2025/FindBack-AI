
import { HttpErrorResponse } from '@angular/common/http';
import { Component, DestroyRef, inject, signal } from '@angular/core';
import { rxResource, takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { finalize } from 'rxjs';
import { AuthService, authErrorMessage } from './auth.service';
import { FrDay, Icon, SpaceNav, StatusChip } from './ui';
import { redirectOnSessionEnd } from './auth.guard';
import { ContactApi, contactError, statusLabels, statusTones } from './contacts/contact-api';
import { ListingApi, listingError } from './listings/listing-api';
import { CalendarDate, ListingTypeBadge } from './listings/listing-ui';

@Component({
  imports: [RouterLink, FrDay, Icon, SpaceNav, StatusChip, CalendarDate, ListingTypeBadge],
  template: `
    <section class="page wrap account-page" aria-labelledby="account-title">
      <fb-space-nav />
      @if (auth.user(); as user) {
        <header class="page-head">
          <div>
            <h1 id="account-title">{{ profile ? 'Mon profil' : 'Tableau de bord' }}</h1>
            <p>{{ profile ? 'Les informations de votre compte et votre session.' : 'Vos annonces et vos dernières demandes de contact, en un coup d’œil.' }}</p>
          </div>
          @if (!profile) { <a class="button primary" routerLink="/publier"><fb-icon name="plus" /> Publier une annonce</a> }
        </header>
        @if (profile) {
          <section class="panel profile-card" aria-labelledby="profile-details">
            <span class="avatar" aria-hidden="true">{{ user.email.charAt(0).toUpperCase() }}</span>
            <div>
              <h2 id="profile-details">Informations du compte</h2>
              <dl class="account-detail">
                <dt><fb-icon name="mail" /> Adresse e-mail</dt>
                <dd>{{ user.email }}</dd>
              </dl>
              <p class="muted account-note">Votre adresse n’apparaît jamais sur les annonces. Vous choisissez, demande par demande, de la partager ou non.</p>
            </div>
          </section>
          @if (user.emailVerificationAvailable) {
            <section class="panel session-card" aria-labelledby="verification-title">
              <span class="icon-tile" [class.success-tile]="user.emailVerified"><fb-icon [name]="user.emailVerified ? 'check' : 'mail'" /></span>
              <div class="session-copy">
                <h2 id="verification-title">Vérification de l’adresse e-mail</h2>
                <p class="muted">{{ user.emailVerified ? 'Votre adresse e-mail est vérifiée.' : 'Votre adresse e-mail reste à vérifier.' }}</p>
              </div>
              @if (!user.emailVerified) {
                <div class="session-actions">
                  <button type="button" class="button secondary" (click)="resend()" [disabled]="sending()">Renvoyer le lien</button>
                  @if (emailNotice()) { <p class="feedback" role="status">{{ emailNotice() }}</p> }
                  @if (emailError()) { <p class="feedback error" role="alert">{{ emailError() }}</p> }
                </div>
              }
            </section>
          }
        } @else {
          <div class="dash-grid">
            <section class="panel dash-card" aria-labelledby="dash-listings-title">
              <header class="dash-card-head">
                <h2 id="dash-listings-title"><fb-icon name="layers" /> Mes annonces</h2>
                @if (listings.value(); as data) {
                  <span class="muted tabular">{{ data.total }} au total</span>
                }
                <a class="button ghost small" routerLink="/mes-annonces">Tout voir <fb-icon name="arrow" /></a>
              </header>
              @if (listings.isLoading()) {
                <div class="dash-skeleton" aria-label="Chargement de vos annonces" role="status">
                  @for (_ of [0, 1, 2]; track $index) { <div class="skeleton dash-skeleton-row" aria-hidden="true"></div> }
                </div>
              } @else if (listings.error()) {
                <div class="dash-state">
                  <p role="alert">{{ listingMessage(listings.error()) }}</p>
                  <button type="button" class="button secondary small" (click)="listings.reload()"><fb-icon name="refresh" /> Réessayer</button>
                </div>
              } @else if (listings.value(); as data) {
                @if (data.items.length) {
                  <ul class="dash-list">
                    @for (listing of data.items.slice(0, 4); track listing.id) {
                      <li>
                        <div class="dash-row-main">
                          <a [routerLink]="['/mes-annonces', listing.id]">{{ listing.title }}</a>
                          <span class="dash-row-meta">
                            <fb-listing-type [type]="listing.type" />
                            @if (listing.status === 'CLOSED') { <span class="listing-closed">Clôturée</span> }
                            <span class="muted"><time [attr.datetime]="listing.eventDate">{{ listing.eventDate | calendarDate:'long' }}</time></span>
                          </span>
                        </div>
                        @if (listing.status === 'ACTIVE') {
                          <a class="button secondary small" [routerLink]="['/mes-annonces', listing.id, 'rapprochements']"
                            [attr.aria-label]="'Rapprochements de « ' + listing.title + ' »'"><fb-icon name="scan" /> Rapprochements</a>
                        }
                      </li>
                    }
                  </ul>
                } @else {
                  <div class="dash-state">
                    <p class="muted">Vous n’avez pas encore d’annonce. Publiez-en une pour lancer la recherche de rapprochements.</p>
                    <a class="button primary small" routerLink="/publier"><fb-icon name="plus" /> Publier une annonce</a>
                  </div>
                }
              }
            </section>
            <section class="panel dash-card" aria-labelledby="dash-requests-title">
              <header class="dash-card-head">
                <h2 id="dash-requests-title"><fb-icon name="inbox" /> Demandes reçues</h2>
                <a class="button ghost small" routerLink="/demandes-de-contact">Tout voir <fb-icon name="arrow" /></a>
              </header>
              @if (incoming.isLoading()) {
                <div class="dash-skeleton" aria-label="Chargement de vos demandes" role="status">
                  @for (_ of [0, 1, 2]; track $index) { <div class="skeleton dash-skeleton-row" aria-hidden="true"></div> }
                </div>
              } @else if (incoming.error()) {
                <div class="dash-state">
                  <p role="alert">{{ contactMessage(incoming.error()) }}</p>
                  <div class="listing-controls">
                    <button type="button" class="button secondary small" (click)="incoming.reload()"><fb-icon name="refresh" /> Réessayer</button>
                    <a class="button ghost small" routerLink="/profil">Mon profil</a>
                  </div>
                </div>
              } @else if (incoming.value(); as data) {
                @if (data.requests.length) {
                  <p class="muted dash-caption">Les plus récentes</p>
                  <ul class="dash-list">
                    @for (request of data.requests.slice(0, 4); track request.id) {
                      <li>
                        <div class="dash-row-main">
                          <a routerLink="/demandes-de-contact">{{ request.sourceTitle ?? 'Annonce supprimée' }}</a>
                          <span class="dash-row-meta">
                            <fb-status-chip [label]="labels[request.status]" [tone]="tones[request.status]" />
                            <span class="muted">{{ request.createdAt | frDay }}</span>
                          </span>
                        </div>
                      </li>
                    }
                  </ul>
                } @else {
                  <div class="dash-state"><p class="muted">Aucune demande reçue pour le moment. Elles apparaîtront ici lorsqu’une personne pensera reconnaître votre objet.</p></div>
                }
              }
            </section>
          </div>
        }
        <section class="panel session-card" aria-labelledby="session-title">
          <span class="icon-tile"><fb-icon name="logout" /></span>
          <div class="session-copy"><h2 id="session-title">Session</h2><p class="muted">Déconnectez-vous de cet appareil.</p></div>
          <div class="session-actions">
            <button type="button" class="button secondary" (click)="logout()" [disabled]="loading()">
              <fb-icon name="logout" /> {{ loading() ? 'Déconnexion en cours…' : 'Se déconnecter' }}
            </button>
            @if (error()) { <p class="feedback error" role="alert">{{ error() }}</p> }
          </div>
        </section>
      }
    </section>
  `,
})
export class AccountPage {
  protected readonly auth = inject(AuthService);
  protected readonly profile = inject(ActivatedRoute).snapshot.data['profile'] === true;
  private readonly listingApi = inject(ListingApi);
  private readonly contactApi = inject(ContactApi);
  /** Dashboard summaries come only from existing read-only endpoints; the profile view makes no extra request. */
  private readonly summaryParams = () => !this.profile && this.auth.user() ? { account: this.auth.user()!.id } : undefined;
  protected readonly listings = rxResource({
    params: this.summaryParams,
    stream: () => this.listingApi.list({ page: 1, type: '', q: '' }, true),
  });
  protected readonly incoming = rxResource({ params: this.summaryParams, stream: () => this.contactApi.list('incoming') });
  protected readonly labels = statusLabels;
  protected readonly tones = statusTones;
  protected readonly listingMessage = listingError;
  protected readonly contactMessage = contactError;
  protected readonly loading = signal(false);
  protected readonly error = signal('');
  protected readonly sending = signal(false);
  protected readonly emailNotice = signal('');
  protected readonly emailError = signal('');
  private readonly router = inject(Router);
  private readonly destroyRef = inject(DestroyRef);

  constructor() {
    redirectOnSessionEnd();
  }

  protected resend() {
    if (this.sending()) return;
    this.emailNotice.set('');
    this.emailError.set('');
    this.sending.set(true);
    this.auth.resendVerification().pipe(takeUntilDestroyed(this.destroyRef), finalize(() => this.sending.set(false))).subscribe({
      next: () => this.emailNotice.set('Si un nouvel envoi est possible, vous recevrez un lien de vérification. Vérifiez aussi vos courriers indésirables.'),
      error: (error: HttpErrorResponse) => this.emailError.set(authErrorMessage(error)),
    });
  }

  protected logout() {
    if (this.loading()) return;
    this.error.set('');
    this.loading.set(true);
    this.auth.logout().pipe(
      takeUntilDestroyed(this.destroyRef),
      finalize(() => this.loading.set(false)),
    ).subscribe({
      next: outcome => {
        void this.router.navigate(['/connexion'], {
          queryParams: outcome === 'local-only' ? { session: 'deconnexion-locale' } : {},
          replaceUrl: true,
        });
      },
      error: (error: HttpErrorResponse) => this.error.set(authErrorMessage(error)),
    });
  }
}
