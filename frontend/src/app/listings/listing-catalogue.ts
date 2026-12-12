import { Component, computed, effect, ElementRef, inject, input, viewChild } from '@angular/core';
import { rxResource, takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
import { FormBuilder, ReactiveFormsModule } from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { distinctUntilChanged, forkJoin, map } from 'rxjs';
import { redirectOnSessionEnd } from '../auth.guard';
import { Icon, SpaceNav } from '../ui';
import { ListingApi, listingError, type ListingQuery, type ListingType } from './listing-api';
import { ListingCard, ListingLoading } from './listing-ui';

@Component({
  selector: 'fb-listing-catalogue',
  imports: [ReactiveFormsModule, RouterLink, Icon, SpaceNav, ListingCard, ListingLoading],
  template: `
    <section class="listing-page wrap" [class.page]="!embedded()" aria-labelledby="listing-catalogue-title">
      @if (own) { <fb-space-nav /> }
      <header class="page-head">
        <div>
          @if (embedded()) {
            <p class="section-label">Catalogue</p>
            <h2 id="listing-catalogue-title" class="section-title">Annonces du campus</h2>
          } @else {
            <h1 id="listing-catalogue-title">{{ own ? 'Mes annonces' : 'Annonces du campus' }}</h1>
          }
          <p>{{ own ? 'Modifiez vos annonces, consultez leurs rapprochements ou clôturez celles qui sont résolues.' : 'Les objets perdus et trouvés signalés sur le campus SophiaTech.' }}</p>
        </div>
        <a class="button primary" routerLink="/publier"><fb-icon name="plus" /> Publier une annonce</a>
      </header>
      @if (notice) { <p class="feedback success" role="status">{{ notice }}</p> }
      <form class="panel listing-filters" [class.compact]="own" [formGroup]="filters" (ngSubmit)="applyFilters()" role="search" aria-label="Filtrer les annonces">
        @if (!own) {
          <div class="field listing-search">
            <label for="listing-search">Rechercher un objet</label>
            <div class="input-icon">
              <fb-icon name="search" />
              <input id="listing-search" formControlName="q" type="search" maxlength="100" placeholder="Ex. trousseau, casque, carte…">
            </div>
          </div>
        }
        <fieldset class="field listing-type-filter">
          <legend class="field-label">Type d’annonce</legend>
          <div class="segmented">
            <label><input type="radio" id="listing-filter-type-all" formControlName="type" value=""><span>Tous</span></label>
            <label><input type="radio" id="listing-filter-type-LOST" formControlName="type" value="LOST"><span>Perdus</span></label>
            <label><input type="radio" id="listing-filter-type-FOUND" formControlName="type" value="FOUND"><span>Trouvés</span></label>
          </div>
        </fieldset>
        @if (!own) { <button class="button secondary listing-submit" type="submit"><fb-icon name="search" /> Rechercher</button> }
      </form>

      <div #results class="listing-results" tabindex="-1" role="region" aria-label="Résultats des annonces"
        [attr.aria-busy]="result.isLoading()">
        @if (result.isLoading()) {
          <fb-listing-loading [cards]="true" />
        } @else if (result.error()) {
          <div class="panel state error listing-feedback">
            <span class="state-mark"><fb-icon name="alert" /></span>
            <h2>Annonces indisponibles</h2>
            <p role="alert">{{ message() }}</p>
            <button class="button secondary" type="button" (click)="result.reload()"><fb-icon name="refresh" /> Réessayer</button>
          </div>
        } @else if (result.value(); as data) {
          @if (!data.page.items.length) {
            <div class="panel state listing-feedback">
              <span class="state-mark"><fb-icon name="search" /></span>
              <h2>{{ own && !query().type ? 'Vous n’avez pas encore d’annonce' : 'Aucune annonce ne correspond' }}</h2>
              <p>{{ query().type || query().q ? 'Essayez un autre mot-clé ou un autre type d’annonce.' : own ? 'Publiez votre première annonce pour lancer la recherche de rapprochements.' : 'Les nouvelles annonces apparaîtront ici.' }}</p>
              @if (query().type || query().q) {
                <button class="button secondary" type="button" (click)="clearFilters()">Effacer les filtres</button>
              } @else if (own) {
                <a class="button primary" routerLink="/publier"><fb-icon name="plus" /> Publier une annonce</a>
              }
            </div>
          } @else {
            <p class="listing-count" aria-live="polite"><strong class="tabular">{{ data.page.total }}</strong> {{ data.page.total === 1 ? 'annonce' : 'annonces' }}@if (query().q) { <span class="muted"> pour « {{ query().q }} »</span> }</p>
            <div class="listing-grid">
              @for (listing of data.page.items; track listing.id) {
                <fb-listing-card [listing]="listing" [options]="data.options" [own]="own" />
              }
            </div>
          }
          @if (data.page.page > 1 || data.page.page * data.page.limit < data.page.total) {
            <nav class="listing-pagination" aria-label="Pagination">
              <button type="button" class="button secondary" [disabled]="data.page.page === 1" (click)="changePage(-1)"><fb-icon name="arrow-left" /> Précédent</button>
              <span class="tabular">Page {{ data.page.page }}@if (data.page.limit > 0 && data.page.total > 0) { <span class="muted"> sur {{ pages(data.page.total, data.page.limit) }}</span> }</span>
              <button type="button" class="button secondary"
                [disabled]="data.page.page >= 1000 || data.page.page * data.page.limit >= data.page.total"
                (click)="changePage(1)">Suivant <fb-icon name="arrow" /></button>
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
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  protected readonly own = this.route.snapshot.data['own'] === true;
  protected readonly notice = this.own ? this.api.takeNotice() : '';
  protected readonly filters = inject(FormBuilder).nonNullable.group({
    q: [''], type: ['' as ListingType | ''],
  });
  protected readonly query = toSignal(this.route.queryParamMap.pipe(
    map(params => {
      const type = params.get('type');
      const page = params.get('page') ?? '';
      return {
        q: this.own ? '' : (params.get('q') ?? '').trim().slice(0, 100),
        type: type === 'LOST' || type === 'FOUND' ? type : '',
        page: /^[1-9]\d{0,3}$/.test(page) && Number(page) <= 1000 ? Number(page) : 1,
      } satisfies ListingQuery;
    }),
    distinctUntilChanged((a, b) => a.q === b.q && a.type === b.type && a.page === b.page),
  ), { requireSync: true });
  private readonly appliedSearch = computed(() => this.query().q);
  protected readonly result = rxResource({
    params: () => this.query(),
    stream: ({ params }) => forkJoin({ page: this.api.list(params, this.own), options: this.api.options }),
  });
  protected readonly message = computed(() => listingError(this.result.error()));

  constructor() {
    if (this.own) redirectOnSessionEnd();
    effect(() => this.filters.controls.q.setValue(this.appliedSearch(), { emitEvent: false }));
    effect(() => this.filters.controls.type.setValue(this.query().type, { emitEvent: false }));
    this.filters.controls.type.valueChanges.pipe(takeUntilDestroyed()).subscribe(type => {
      this.navigate({ q: this.appliedSearch(), type, page: 1 });
    });
  }

  protected pages(total: number, limit: number) {
    return Math.min(1000, Math.ceil(total / limit));
  }

  protected applyFilters() {
    const { q, type } = this.filters.getRawValue();
    this.navigate({ q: q.trim(), type, page: 1 });
  }
  protected clearFilters() {
    this.filters.reset(undefined, { emitEvent: false });
    this.applyFilters();
  }
  protected changePage(offset: number) {
    this.results().nativeElement.focus();
    const query = this.query();
    this.navigate({ ...query, page: query.page + offset });
  }

  private navigate({ q, type, page }: ListingQuery) {
    void this.router.navigate([], {
      relativeTo: this.route, queryParamsHandling: 'merge', preserveFragment: true,
      queryParams: { q: q || null, type: type || null, page: page === 1 ? null : page },
    });
  }
}
