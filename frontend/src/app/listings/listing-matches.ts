import { DatePipe, DecimalPipe, registerLocaleData } from '@angular/common';
import localeFr from '@angular/common/locales/fr';
import { HttpErrorResponse } from '@angular/common/http';
import { Component, DestroyRef, LOCALE_ID, inject, signal } from '@angular/core';
import { rxResource, takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { concat, exhaustMap, finalize, map, of, switchMap, take, takeWhile, timer } from 'rxjs';
import { redirectOnSessionEnd } from '../auth.guard';
import { ContactRequestDialog } from '../contacts/contact-request-dialog';
import { ListingApi, listingError, type AnalysisStatus, type ListingMatches, type PhotoAnalysisState, type TextAnalysisState } from './listing-api';
import { CalendarDate, ListingLoading, ListingTypeBadge } from './listing-ui';

registerLocaleData(localeFr);

const analysing = (result: ListingMatches) => {
  const active = (status?: AnalysisStatus<PhotoAnalysisState>) =>
    (status?.state === 'PENDING' && !status.deferredReason) || status?.state === 'PROCESSING';
  return active(result.analysis) || active(result.photoAnalysis);
};
const statusText: Record<TextAnalysisState, string> = {
  PENDING: 'Analyse du texte en attente.',
  PROCESSING: 'Analyse du texte en cours.',
  COMPLETED: 'Analyse du texte terminée.',
  FAILED: 'L’analyse du texte a échoué.',
  UNAVAILABLE: 'L’analyse du texte est momentanément indisponible.',
  NOT_REQUESTED: 'Le texte de cette annonce doit être analysé pour chercher des rapprochements.',
  CLOSED: 'Cette annonce clôturée ne participe plus aux rapprochements.',
};
const photoStatusText: Record<PhotoAnalysisState, string> = {
  NO_PHOTO: 'Aucune photo à analyser.',
  PENDING: 'Analyse de la photo en attente.',
  PROCESSING: 'Analyse de la photo en cours.',
  COMPLETED: 'Analyse de la photo terminée.',
  FAILED: 'L’analyse de la photo a échoué.',
  UNAVAILABLE: 'L’analyse de la photo est indisponible.',
  NOT_REQUESTED: 'Vous pouvez demander l’analyse de cette photo.',
  CLOSED: 'Cette annonce clôturée ne participe plus aux rapprochements.',
};

@Component({
  imports: [RouterLink, DatePipe, DecimalPipe, CalendarDate, ListingTypeBadge, ListingLoading, ContactRequestDialog],
  providers: [{ provide: LOCALE_ID, useValue: 'fr-FR' }],
  template: `
    <section class="wrap listing-page match-page" aria-labelledby="match-title">
      <a class="listing-back" [routerLink]="['/mes-annonces', id()]">Retour à l’annonce</a>
      <fb-contact-request-dialog #contact />
      <header class="listing-heading">
        <h1 id="match-title">Rapprochements</h1>
        @if (data.hasValue()) { <p class="muted">{{ data.value().source.title }}</p> }
      </header>
      @if (data.error()) {
        <div class="panel listing-feedback">
          <p role="alert">{{ message(data.error()) }}</p>
          <button type="button" class="button secondary" (click)="refresh()">Réessayer</button>
        </div>
      } @else if (data.value(); as result) {
        @if (result.source.objectWarning === 'TEXT_PHOTO_CONFLICT') {
          <div class="panel listing-feedback" role="status">
            <h2>Vérifiez le type d’objet</h2>
            <p class="muted">Le texte et la photo semblent décrire des types d’objets différents. Vérifiez le titre, la catégorie ou la photo.</p>
            <a class="button secondary" [routerLink]="['/mes-annonces', result.source.id, 'modifier']">Modifier mon annonce</a>
          </div>
        }
        <div class="panel match-analysis">
          <div>
            <h2>Analyse du texte</h2>
            <p class="muted" role="status">
              @if (result.analysis.deferredReason === 'QUOTA') {
                Le quota quotidien d’analyse est atteint. L’analyse pourra reprendre automatiquement à partir du
                {{ result.analysis.nextEligibleAt | date:'d MMMM y à HH:mm':'+0000' }} UTC.
              } @else {
                {{ statuses[result.analysis.state] }}
              }
            </p>
            @if (result.analysis.state === 'FAILED' && !result.analysis.canRetry) {
              <p class="muted">La limite de relances pour cette version du texte est atteinte.</p>
            }
          </div>
          <div class="listing-controls">
            @if (result.analysis.canRetry) {
              <button type="button" class="button primary" [disabled]="retrying() || data.isLoading()"
                [attr.aria-busy]="retrying()" (click)="retry(result.source.id)">
                {{ retrying() ? 'Demande en cours…' : result.analysis.state === 'FAILED' ? 'Relancer l’analyse' : 'Lancer l’analyse' }}
              </button>
            }
            <button type="button" class="button secondary" [disabled]="data.isLoading() || retrying()" (click)="refresh()">Actualiser</button>
          </div>
        </div>
        @if (result.photoAnalysis; as photo) {
          <div class="panel match-analysis">
            <div>
              <h2>Analyse de la photo</h2>
              <p class="muted" role="status">
                @if (photo.deferredReason === 'QUOTA') {
                  Le quota quotidien d’analyse des photos est atteint. Reprise possible à partir du
                  {{ photo.nextEligibleAt | date:'d MMMM y à HH:mm':'+0000' }} UTC.
                } @else {
                  {{ photoStatuses[photo.state] }}
                }
              </p>
              @if (photo.canRetry || photo.canUpgrade) {
                <p class="muted">En lançant l’analyse, vous envoyez la photo sans métadonnées à OpenAI.
                  Vérifiez qu’elle montre uniquement l’objet et ne contient aucune donnée personnelle.</p>
              } @else if (photo.state === 'FAILED') {
                <p class="muted">La limite de relances pour cette photo est atteinte.</p>
              }
            </div>
            @if (photo.canRetry || photo.canUpgrade) {
              <div class="listing-controls">
                <button type="button" class="button secondary" [disabled]="retrying() || data.isLoading()"
                  (click)="retry(result.source.id, true)">
                  {{ photo.canUpgrade ? 'Préciser le type d’objet' : photo.state === 'FAILED' ? 'Relancer l’analyse de la photo' : 'Analyser la photo' }}
                </button>
              </div>
            }
          </div>
        }
        @if (retryError()) { <p class="feedback error" role="alert">{{ retryError() }}</p> }
        @if (result.analysis.state === 'COMPLETED') {
          <div class="match-results">
            <p class="muted">Un score indique une similarité. La propriété de l’objet reste à confirmer.</p>
            @if (!result.matches.length) {
              <div class="panel listing-feedback"><h2>Aucun rapprochement pour le moment</h2>
                <p class="muted">Vous pouvez revenir après la publication de nouvelles annonces.</p></div>
            } @else {
              <ol class="match-list" aria-label="Correspondances potentielles dans l’ordre du classement">
                @for (match of result.matches; track match.listing.id) {
                  <li class="panel match-card">
                    <div class="match-card-header">
                      <div>
                        <fb-listing-type [type]="match.listing.type" />
                        <h2><a [routerLink]="['/annonces', match.listing.id]">{{ match.listing.title }}</a></h2>
                        <p class="muted">{{ match.listing.zoneLabel ?? 'Zone non renseignée' }} · {{ match.listing.eventDate | calendarDate }}</p>
                        @if (match.rankingEvidence) {
                          <p><strong>À vérifier</strong><span class="muted"> · {{ match.rankingEvidence === 'NO_COMPARABLE_VISUAL'
                            ? 'photo absente ou éléments visuels insuffisants' : 'détails distinctifs insuffisants' }}</span></p>
                        }
                      </div>
                      <div class="match-score">
                        <span>Similarité</span><strong>{{ match.score | number:'1.0-1' }} / 100</strong>
                        <span>Complétude {{ match.completeness | number:'1.0-1' }} %</span>
                      </div>
                    </div>
                    <button class="button secondary" type="button" (click)="contact.open(match.listing, result.source)">Demander un contact</button>
                    <details class="match-evidence">
                      <summary>Détail du score</summary>
                      <dl>
                        @if (match.rankingScore !== undefined && match.rankingScore !== match.score) {
                          <div><dt>Score de classement</dt><dd>{{ match.rankingScore | number:'1.0-1' }} / 100 · détails visuels pris en compte</dd></div>
                        }
                        @if (match.objectScore !== undefined) {
                          <div><dt>Similarité de l’objet</dt><dd>{{ match.objectScore | number:'1.0-1' }} / 100 · {{ match.visual === null ? 'texte seul' : 'texte et photo' }}</dd></div>
                        }
                        <div><dt>Texte</dt><dd>{{ match.text | number:'1.0-1' }} / 100 · poids {{ match.weights.text * 100 | number:'1.0-2' }} %</dd></div>
                        <div><dt>Distance approximative</dt><dd>
                          @if (match.distanceKm !== null) {
                            {{ match.distanceKm | number:'1.0-2' }} km · {{ match.geography | number:'1.0-1' }} / 100 · poids {{ match.weights.geography * 100 | number:'1.0-2' }} %
                          } @else { Indisponible }
                        </dd></div>
                        <div><dt>Écart entre les dates</dt><dd>{{ match.daysElapsed }} j · {{ match.time | number:'1.0-1' }} / 100 · poids {{ match.weights.time * 100 | number:'1.0-2' }} %</dd></div>
                        <div><dt>Critère visuel</dt><dd>
                          @if (match.visual !== null) {
                            {{ match.visual | number:'1.0-1' }} / 100 · poids {{ match.weights.visual * 100 | number:'1.0-2' }} %
                            @if (match.visualEvidence; as evidence) {
                              · {{ evidence.matched }} critères concordants sur {{ evidence.compared }} comparables
                            }
                            @if (match.weightedVisual) { · critères pondérés }
                          } @else if (match.visualEvidence) {
                            Éléments visuels insuffisants · moins de trois attributs comparables
                          } @else {
                            Éléments visuels insuffisants · photo absente ou analyse indisponible
                          }
                        </dd></div>
                      </dl>
                    </details>
                  </li>
                }
              </ol>
            }
          </div>
        }
      } @else {
        <fb-listing-loading />
      }
    </section>
  `,
})
export class ListingMatchesPage {
  private readonly route = inject(ActivatedRoute);
  private readonly api = inject(ListingApi);
  private readonly destroyRef = inject(DestroyRef);
  protected readonly id = toSignal(this.route.paramMap.pipe(map(params => params.get('id')!)), {
    initialValue: this.route.snapshot.paramMap.get('id')!,
  });
  protected readonly statuses = statusText;
  protected readonly photoStatuses = photoStatusText;
  protected readonly message = listingError;
  protected readonly retrying = signal(false);
  protected readonly retryError = signal('');
  protected readonly data = rxResource({
    params: () => this.id(),
    stream: ({ params }) => this.api.matches(params).pipe(switchMap(initial => analysing(initial)
      ? concat(of(initial), timer(4_000, 4_000).pipe(take(15), exhaustMap(() => this.api.matches(params)),
        takeWhile(result => analysing(result), true)))
      : of(initial))),
  });

  constructor() { redirectOnSessionEnd(); }

  protected refresh() {
    this.retryError.set('');
    this.data.reload();
  }

  protected retry(id: string, photo = false) {
    if (this.retrying()) return;
    this.retryError.set('');
    this.retrying.set(true);
    const request = photo ? this.api.retryPhotoAnalysis(id) : this.api.retryAnalysis(id);
    request.pipe(takeUntilDestroyed(this.destroyRef), finalize(() => this.retrying.set(false))).subscribe({
      next: () => { if (this.id() === id) this.refresh(); },
      error: (error: unknown) => {
        if (this.id() !== id) return;
        const code = error instanceof HttpErrorResponse ? error.error?.code : undefined;
        this.retryError.set(code === 'ANALYSIS_RETRY_UNAVAILABLE' ? 'Cette analyse ne peut pas être relancée. Actualisez son état.' :
          code === 'ANALYSIS_UNAVAILABLE' ?
            (photo ? 'L’analyse de la photo est momentanément indisponible.' : 'L’analyse du texte est momentanément indisponible.') : listingError(error));
      },
    });
  }
}
