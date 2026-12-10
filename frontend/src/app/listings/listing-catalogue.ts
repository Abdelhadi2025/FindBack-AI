import { Component, computed, ElementRef, inject, input, signal, viewChild } from '@angular/core';
import { rxResource } from '@angular/core/rxjs-interop';
import { FormBuilder, ReactiveFormsModule } from '@angular/forms';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { forkJoin } from 'rxjs';
import { redirectOnSessionEnd } from '../auth.guard';
import { Icon } from '../ui';
import { ListingApi, listingError, type ListingQuery, type ListingType } from './listing-api';
import { ListingCard, ListingLoading } from './listing-ui';

@Component({
  selector: 'fb-listing-catalogue',
  imports: [ReactiveFormsModule, RouterLink, Icon, ListingCard, ListingLoading],
  template: `
    <section class="listing-page wrap" aria-labelledby="listing-catalogue-title">
      <header class="listing-page-head">
        <div>
          @if (embedded()) {
            <h2 id="listing-catalogue-title">Annonces du campus</h2>
          } @else {
            <h1 id="listing-catalogue-title">{{ own ? 'Mes annonces' : 'Annonces du campus' }}</h1>
          }
          <p class="muted">{{ own ? 'Modifiez vos signalements ou clôturez ceux qui sont résolus.' : 'Consultez les signalements actifs du campus SophiaTech.' }}</p>
        </div>
        <a class="button primary" routerLink="/publier">Publier une annonce <fb-icon name="arrow" /></a>
      </header>
      @if (notice) { <p class="feedback" role="status">{{ notice }}</p> }
      <form class="panel listing-filters" [formGroup]="filters" (ngSubmit)="applyFilters()">
        @if (!own) {
          <div class="field">
            <label for="listing-search">Rechercher un objet</label>
            <input id="listing-search" formControlName="q" type="search" maxlength="100" placeholder="Ex. trousseau, casque…">
          </div>
        }
        <div class="field">
          <label for="listing-filter-type">Type d’annonce</label>
          <select id="listing-filter-type" formControlName="type">
            <option value="">Tous les types</option>
            <option value="LOST">Objets perdus</option>
            <option value="FOUND">Objets trouvés</option>
          </select>
        </div>
        <button class="button secondary" type="submit">Appliquer les filtres</button>
      </form>

      <div #results class="listing-results" tabindex="-1" role="region" aria-label="Résultats des annonces"
        [attr.aria-busy]="result.isLoading()">
        @if (result.isLoading()) {
          <fb-listing-loading [cards]="true" />
        } @else if (result.error()) {
          <div class="panel listing-feedback">
            <p role="alert">{{ message() }}</p>
            <button class="button secondary" type="button" (click)="result.reload()">Réessayer</button>
          </div>
        } @else if (result.value(); as data) {
          @if (!data.page.items.length) {
            <div class="panel listing-feedback">
              <span class="icon-tile"><fb-icon name="scan" /></span>
              <h2>{{ own && !query().type ? 'Vous n’avez pas encore d’annonce' : 'Aucune annonce à afficher' }}</h2>
              <p class="muted">{{ query().type || query().q ? 'Essayez un autre mot-clé ou type d’annonce.' : 'Les nouvelles annonces apparaîtront ici.' }}</p>
              @if (query().type || query().q) {
                <button class="button secondary" type="button" (click)="clearFilters()">Effacer les filtres</button>
              }
            </div>
          } @else {
            <p class="muted listing-count" aria-live="polite">{{ data.page.total }} {{ data.page.total === 1 ? 'annonce' : 'annonces' }} · Page {{ data.page.page }}</p>
            <div class="listing-grid">
              @for (listing of data.page.items; track listing.id) {
                <fb-listing-card [listing]="listing" [options]="data.options" [own]="own" />
              }
            </div>
          }
          @if (data.page.page > 1 || data.page.page * data.page.limit < data.page.total) {
            <nav class="listing-pagination" aria-label="Pagination">
              <button type="button" class="button secondary" [disabled]="data.page.page === 1" (click)="changePage(-1)">Précédent</button>
              <span>Page {{ data.page.page }}</span>
              <button type="button" class="button secondary"
                [disabled]="data.page.page >= 1000 || data.page.page * data.page.limit >= data.page.total"
                (click)="changePage(1)">Suivant</button>
            </nav>
          }
        }
      </div>
    </section>
  `,
})
export class ListingCatalogue {
  readonly embedded = input(false);
  private readonly results = viewChild.required<ElementRef<HTMLElement>>('results');
  private readonly api = inject(ListingApi);
  protected readonly own = inject(ActivatedRoute).snapshot.data['own'] === true;
  protected readonly notice = this.own ? this.api.takeNotice() : '';
  protected readonly filters = inject(FormBuilder).nonNullable.group({
    q: [''], type: ['' as ListingType | ''],
  });
  protected readonly query = signal<ListingQuery>({ q: '', type: '', page: 1 });
  protected readonly result = rxResource({
    params: () => this.query(),
    stream: ({ params }) => forkJoin({ page: this.api.list(params, this.own), options: this.api.options }),
  });
  protected readonly message = computed(() => listingError(this.result.error()));

  constructor() {
    if (this.own) redirectOnSessionEnd();
  }

  protected applyFilters() {
    const { q, type } = this.filters.getRawValue();
    this.query.set({ q: q.trim(), type, page: 1 });
  }
  protected clearFilters() {
    this.filters.reset();
    this.applyFilters();
  }
  protected changePage(offset: number) {
    this.results().nativeElement.focus();
    this.query.update(query => ({ ...query, page: query.page + offset }));
  }
}
