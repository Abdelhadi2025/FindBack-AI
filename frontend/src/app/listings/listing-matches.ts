import { DatePipe, DecimalPipe, registerLocaleData } from '@angular/common';
import localeFr from '@angular/common/locales/fr';
import { HttpErrorResponse } from '@angular/common/http';
import { Component, DestroyRef, LOCALE_ID, inject, signal } from '@angular/core';
import { rxResource, takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { concat, exhaustMap, finalize, map, of, switchMap, take, takeWhile, timer } from 'rxjs';
import { redirectOnSessionEnd } from '../auth.guard';
import { ListingApi, listingError, type TextAnalysisState } from './listing-api';
import { CalendarDate, ListingLoading, ListingTypeBadge } from './listing-ui';

registerLocaleData(localeFr);

const analysing = ({ state, deferredReason }: { state: TextAnalysisState; deferredReason?: 'QUOTA' }) =>
  (state === 'PENDING' && !deferredReason) || state === 'PROCESSING';
const statusText: Record<TextAnalysisState, string> = {
  PENDING: 'Analyse du texte en attente.',
  PROCESSING: 'Analyse du texte en cours.',
  COMPLETED: 'Analyse du texte terminée.',
  FAILED: 'L’analyse du texte a échoué.',
  UNAVAILABLE: 'L’analyse du texte est momentanément indisponible.',
  NOT_REQUESTED: 'Le texte de cette annonce doit être analysé pour chercher des rapprochements.',
  CLOSED: 'Cette annonce clôturée ne participe plus aux rapprochements.',
};

@Component({
  imports: [RouterLink, DatePipe, DecimalPipe, CalendarDate, ListingTypeBadge, ListingLoading],
  providers: [{ provide: LOCALE_ID, useValue: 'fr-FR' }],
  template: `
    <section class="wrap listing-page match-page" aria-labelledby="match-title">
      <a class="listing-back" [routerLink]="['/mes-annonces', id()]">Retour à l’annonce</a>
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
          @if (retryError()) { <p class="feedback error" role="alert">{{ retryError() }}</p> }
        </div>
        @if (result.analysis.state === 'COMPLETED') {
          <div class="match-results">
            <p class="muted">Un score indique une similarité. La propriété de l’objet reste à confirmer.</p>
            @if (!result.matches.length) {
              <div class="panel listing-feedback"><h2>Aucun rapprochement pour le moment</h2>
                <p class="muted">Vous pouvez revenir après la publication de nouvelles annonces.</p></div>
            } @else {
              <ol class="match-list" aria-label="Correspondances potentielles, de la plus proche à la moins proche">
                @for (match of result.matches; track match.listing.id) {
                  <li class="panel match-card">
                    <div class="match-card-header">
                      <div>
                        <fb-listing-type [type]="match.listing.type" />
                        <h2><a [routerLink]="['/annonces', match.listing.id]">{{ match.listing.title }}</a></h2>
                        <p class="muted">{{ match.listing.zoneLabel ?? 'Zone non renseignée' }} · {{ match.listing.eventDate | calendarDate }}</p>
                      </div>
                      <div class="match-score">
                        <span>Similarité</span><strong>{{ match.score | number:'1.0-1' }} / 100</strong>
                        <span>Complétude {{ match.completeness | number:'1.0-1' }} %</span>
                      </div>
                    </div>
                    <details class="match-evidence">
                      <summary>Détail du score</summary>
                      <dl>
                        <div><dt>Texte</dt><dd>{{ match.text | number:'1.0-1' }} / 100 · poids {{ match.weights.text * 100 | number:'1.0-2' }} %</dd></div>
                        <div><dt>Distance approximative</dt><dd>
                          @if (match.distanceKm !== null) {
                            {{ match.distanceKm | number:'1.0-2' }} km · {{ match.geography | number:'1.0-1' }} / 100 · poids {{ match.weights.geography * 100 | number:'1.0-2' }} %
                          } @else { Indisponible }
                        </dd></div>
                        <div><dt>Écart entre les dates</dt><dd>{{ match.daysElapsed }} j · {{ match.time | number:'1.0-1' }} / 100 · poids {{ match.weights.time * 100 | number:'1.0-2' }} %</dd></div>
                        <div><dt>Critère visuel</dt><dd>Indisponible</dd></div>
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
  protected readonly message = listingError;
  protected readonly retrying = signal(false);
  protected readonly retryError = signal('');
  protected readonly data = rxResource({
    params: () => this.id(),
    stream: ({ params }) => this.api.matches(params).pipe(switchMap(initial => analysing(initial.analysis)
      ? concat(of(initial), timer(4_000, 4_000).pipe(take(15), exhaustMap(() => this.api.matches(params)),
        takeWhile(result => analysing(result.analysis), true)))
      : of(initial))),
  });

  constructor() { redirectOnSessionEnd(); }

  protected refresh() {
    this.retryError.set('');
    this.data.reload();
  }

  protected retry(id: string) {
    if (this.retrying()) return;
    this.retryError.set('');
    this.retrying.set(true);
    this.api.retryAnalysis(id).pipe(takeUntilDestroyed(this.destroyRef), finalize(() => this.retrying.set(false))).subscribe({
      next: () => { if (this.id() === id) this.refresh(); },
      error: (error: unknown) => {
        if (this.id() !== id) return;
        const code = error instanceof HttpErrorResponse ? error.error?.code : undefined;
        this.retryError.set(code === 'ANALYSIS_RETRY_UNAVAILABLE' ? 'Cette analyse ne peut pas être relancée. Actualisez son état.' :
          code === 'ANALYSIS_UNAVAILABLE' ? 'L’analyse du texte est momentanément indisponible.' : listingError(error));
      },
    });
  }
}
