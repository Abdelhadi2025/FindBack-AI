import { Component, computed, input, Pipe, type PipeTransform } from '@angular/core';
import { RouterLink } from '@angular/router';
import { Icon } from '../ui';
import { listingLabel, listingPhotoUrl, type Listing, type ListingOptions, type ListingType } from './listing-api';
import { ListingPhoto } from './listing-photo';

const months = ['janv.', 'févr.', 'mars', 'avr.', 'mai', 'juin', 'juil.', 'août', 'sept.', 'oct.', 'nov.', 'déc.'];

/** Formats an ISO civil date without time zone conversion: numeric (01/12/2026) or long (1 déc. 2026). */
@Pipe({ name: 'calendarDate' })
export class CalendarDate implements PipeTransform {
  transform(value: string, format: 'numeric' | 'long' = 'numeric') {
    const [year, month, day] = value.split('-');
    if (format === 'long') {
      const name = months[Number(month) - 1];
      if (name) return `${Number(day)} ${name} ${year}`;
    }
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
      <fb-listing-photo [source]="photo()" [category]="listing().category" [alt]="'Photo de l’objet : ' + listing().title" />
      <div class="listing-card-content">
        <div class="listing-tags">
          <fb-listing-type [type]="listing().type" />
          @if (listing().status === 'CLOSED') { <span class="listing-closed">Clôturée</span> }
        </div>
        <h3><a [routerLink]="[own() ? '/mes-annonces' : '/annonces', listing().id]">{{ listing().title }}</a></h3>
        <p class="muted listing-excerpt">{{ listing().description }}</p>
        <div class="listing-card-meta">
          <span><fb-icon name="pin" /> {{ zone() }}</span>
          <span><fb-icon name="calendar" /> <time [attr.datetime]="listing().eventDate">{{ listing().eventDate | calendarDate:'long' }}</time></span>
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
          @if (cards()) { <div class="skeleton skeleton-media"></div> }
          <div class="skeleton-body">
            <div class="skeleton skeleton-line short"></div>
            <div class="skeleton skeleton-line title"></div>
            <div class="skeleton skeleton-line"></div>
            <div class="skeleton skeleton-line"></div>
          </div>
        </div>
      }
    </div>
  `,
})
export class ListingLoading {
  readonly cards = input(false);
  protected readonly placeholders = computed(() => this.cards() ? [0, 1, 2] : [0]);
}
