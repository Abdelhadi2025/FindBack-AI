import { Component, computed, input, Pipe, type PipeTransform } from '@angular/core';
import { RouterLink } from '@angular/router';
import { Icon } from '../ui';
import { listingLabel, listingPhotoUrl, type Listing, type ListingOptions, type ListingType } from './listing-api';
import { ListingPhoto } from './listing-photo';

@Pipe({ name: 'calendarDate' })
export class CalendarDate implements PipeTransform {
  transform(value: string) {
    const [year, month, day] = value.split('-');
    return `${day}/${month}/${year}`;
  }
}

@Component({
  selector: 'fb-listing-type',
  template: `
    <span class="listing-type" [class.found-type]="type() === 'FOUND'">
      {{ type() === 'LOST' ? 'Objet perdu' : 'Objet trouvé' }}
    </span>
  `,
})
export class ListingTypeBadge {
  readonly type = input.required<ListingType>();
}

@Component({
  selector: 'fb-listing-card',
  imports: [CalendarDate, RouterLink, Icon, ListingTypeBadge, ListingPhoto],
  template: `
    <article class="panel listing-card">
      <fb-listing-photo [source]="photo()" [alt]="'Photo de l’objet : ' + listing().title" />
      <div class="listing-card-content">
        <div class="listing-tags">
          <fb-listing-type [type]="listing().type" />
          @if (listing().status === 'CLOSED') { <span class="listing-closed">Clôturée</span> }
        </div>
        <h3><a [routerLink]="[own() ? '/mes-annonces' : '/annonces', listing().id]">{{ listing().title }}</a></h3>
        <p class="muted listing-excerpt">{{ listing().description }}</p>
        <div class="listing-card-meta">
          <span><fb-icon name="pin" /> {{ zone() }}</span>
          <time [attr.datetime]="listing().eventDate">{{ listing().eventDate | calendarDate }}</time>
        </div>
      </div>
    </article>
  `,
})
export class ListingCard {
  readonly listing = input.required<Listing>();
  readonly options = input.required<ListingOptions>();
  readonly own = input(false);
  protected readonly zone = computed(() => listingLabel(this.options().zones, this.listing().zoneId));
  protected readonly photo = computed(() => listingPhotoUrl(this.listing(), this.own()));
}

@Component({
  selector: 'fb-listing-loading',
  template: `
    <div [class.listing-grid]="cards()" role="status" aria-label="Chargement des annonces">
      @for (_ of placeholders(); track $index) {
        <div class="panel listing-skeleton" aria-hidden="true">
          <div class="skeleton-wide"></div><div class="skeleton-line"></div><div class="skeleton-line"></div>
        </div>
      }
    </div>
  `,
})
export class ListingLoading {
  readonly cards = input(false);
  protected readonly placeholders = computed(() => this.cards() ? [0, 1, 2] : [0]);
}
