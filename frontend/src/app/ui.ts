import { Component, input, Pipe, type PipeTransform } from '@angular/core';
import { RouterLink, RouterLinkActive } from '@angular/router';

export type IconName = 'mark' | 'arrow' | 'arrow-left' | 'eye' | 'eye-off' | 'lock' | 'grid' | 'user' | 'activity' |
  'logout' | 'case' | 'pin' | 'check' | 'scan' | 'mail' | 'refresh' | 'search' | 'calendar' | 'tag' | 'shield' |
  'inbox' | 'send' | 'clock' | 'x' | 'alert' | 'menu' | 'key' | 'bag' | 'shirt' | 'card' | 'device' | 'image' |
  'plus' | 'layers' | 'edit' | 'trash';

@Component({
  selector: 'fb-icon',
  template: `
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7"
      stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">
      @switch (name()) {
        @case ('mark') {
          <path d="M10 4H7a3 3 0 0 0-3 3v3m10 10h3a3 3 0 0 0 3-3v-3M5 19l5-5m4-4 5-5"/>
          <path d="m12 8 4 4-4 4-4-4z"/>
        }
        @case ('arrow') { <path d="M4 12h15m-6-6 6 6-6 6"/> }
        @case ('arrow-left') { <path d="M20 12H5m6-6-6 6 6 6"/> }
        @case ('eye') { <path d="M2 12s3.5-6 10-6 10 6 10 6-3.5 6-10 6-10-6-10-6Z"/><circle cx="12" cy="12" r="2.5"/> }
        @case ('eye-off') { <path d="m3 3 18 18M10.6 6.1 12 6c6.5 0 10 6 10 6a17 17 0 0 1-3.1 3.4M6.3 7.6A17 17 0 0 0 2 12s3.5 6 10 6a10 10 0 0 0 4.1-.8"/> }
        @case ('lock') { <rect x="5" y="10" width="14" height="11" rx="2"/><path d="M8 10V7a4 4 0 1 1 8 0v3m-4 4v3"/> }
        @case ('grid') { <rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/> }
        @case ('user') { <circle cx="12" cy="8" r="3.5"/><path d="M4 21v-2a7 7 0 0 1 7-7h2a7 7 0 0 1 7 7v2"/> }
        @case ('activity') { <path d="M2 12h5l3-7 4 14 3-7h5"/> }
        @case ('logout') { <path d="M11 4H5v16h6m-1-8h11m-4-4 4 4-4 4"/> }
        @case ('case') { <rect x="4" y="7" width="16" height="13" rx="3"/><path d="M8 7V5a1 1 0 0 1 1-1h6a1 1 0 0 1 1 1v2M4 12h16m-9 0v2h2v-2"/> }
        @case ('pin') { <path d="M19 10c0 5-7 10-7 10S5 15 5 10a7 7 0 0 1 14 0Z"/><circle cx="12" cy="10" r="2"/> }
        @case ('check') { <path d="m5 12 5 5L19 7"/> }
        @case ('scan') { <path d="M3 8V5a2 2 0 0 1 2-2h3m8 0h3a2 2 0 0 1 2 2v3m0 8v3a2 2 0 0 1-2 2h-3m-8 0H5a2 2 0 0 1-2-2v-3M3 12h18"/> }
        @case ('mail') { <rect x="3" y="5" width="18" height="14" rx="2"/><path d="m4 7 8 6 8-6"/> }
        @case ('refresh') { <path d="M20 5v5h-5M4 19v-5h5m-4-4a7 7 0 0 1 12-4l3 4m-16 4 3 4a7 7 0 0 0 12-4"/> }
        @case ('search') { <circle cx="11" cy="11" r="6.5"/><path d="m16 16 4.5 4.5"/> }
        @case ('calendar') { <rect x="4" y="5" width="16" height="15" rx="2"/><path d="M4 10h16M9 3v4m6-4v4"/> }
        @case ('tag') { <path d="M3 12V4h8l9 9-8 8-9-9Z"/><circle cx="7.5" cy="8.5" r="1.3"/> }
        @case ('shield') { <path d="M12 3 5 6v5c0 5 3 8.5 7 10 4-1.5 7-5 7-10V6l-7-3Z"/><path d="m9 12 2 2 4-4"/> }
        @case ('inbox') { <path d="M4 13 6.5 5h11L20 13v6H4v-6Z"/><path d="M4 13h5l1 2h4l1-2h5"/> }
        @case ('send') { <path d="m4 12 16-8-6 16-3-6.5L4 12Z"/><path d="m11 13.5 9-9.5"/> }
        @case ('clock') { <circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/> }
        @case ('x') { <path d="m6 6 12 12M18 6 6 18"/> }
        @case ('alert') { <path d="M12 4 2.8 19.5h18.4L12 4Z"/><path d="M12 10v4m0 3v.01"/> }
        @case ('menu') { <path d="M4 7h16M4 12h16M4 17h10"/> }
        @case ('key') { <circle cx="8" cy="14" r="4"/><path d="m11 11 9-9m-4 4 3 3m-6-1 2 2"/> }
        @case ('bag') { <path d="M6 8h12l1 12H5L6 8Z"/><path d="M9 10V7a3 3 0 0 1 6 0v3"/> }
        @case ('shirt') { <path d="M8 4 3.5 7l2 4L8 10v10h8V10l2.5 1 2-4L16 4c-.7 1.4-2.2 2.2-4 2.2S8.7 5.4 8 4Z"/> }
        @case ('card') { <rect x="3" y="6" width="18" height="12" rx="2"/><path d="M3 10h18M7 15h4"/> }
        @case ('device') { <rect x="7" y="3" width="10" height="18" rx="2.5"/><path d="M11 17.5h2"/> }
        @case ('image') { <rect x="3.5" y="5" width="17" height="14" rx="2"/><circle cx="9" cy="10" r="1.6"/><path d="m4 17 5-4.5 3.5 3 3-2.5L20 17"/> }
        @case ('plus') { <path d="M12 5v14M5 12h14"/> }
        @case ('layers') { <path d="m12 4 8.5 4.5L12 13 3.5 8.5 12 4Z"/><path d="m3.5 12.5 8.5 4.5 8.5-4.5M3.5 16.5 12 21l8.5-4.5"/> }
        @case ('edit') { <path d="M4 20h4L19 9l-4-4L4 16v4Z"/><path d="m13.5 6.5 4 4"/> }
        @case ('trash') { <path d="M4 7h16M10 11v6m4-6v6M6 7l1 13h10l1-13M9 7V4h6v3"/> }
      }
    </svg>
  `,
})
export class Icon {
  readonly name = input.required<IconName>();
}

@Component({
  selector: 'fb-brand',
  imports: [RouterLink, Icon],
  template: `
    <a class="brand" routerLink="/" aria-label="FindBack AI, accueil">
      <span class="brand-mark"><fb-icon name="mark" /></span>
      <span>FindBack<span class="brand-ai"> AI</span></span>
    </a>
  `,
})
export class Brand {}

export type Tone = 'neutral' | 'progress' | 'success' | 'danger' | 'accent';

/** Text label with a tone. Colour only reinforces the visible text. */
@Component({
  selector: 'fb-status-chip',
  host: { class: 'chip', '[attr.data-tone]': 'tone()' },
  template: `<span class="chip-dot" aria-hidden="true"></span>{{ label() }}`,
})
export class StatusChip {
  readonly label = input.required<string>();
  readonly tone = input<Tone>('neutral');
}

/** Shared navigation for every page of the personal space. */
@Component({
  selector: 'fb-space-nav',
  imports: [RouterLink, RouterLinkActive, Icon],
  template: `
    <nav class="space-nav" aria-label="Espace personnel">
      <a routerLink="/tableau-de-bord" routerLinkActive="current" ariaCurrentWhenActive="page"><fb-icon name="grid" /> Tableau de bord</a>
      <a routerLink="/mes-annonces" routerLinkActive="current" ariaCurrentWhenActive="page"><fb-icon name="layers" /> Mes annonces</a>
      <a routerLink="/demandes-de-contact" routerLinkActive="current" ariaCurrentWhenActive="page"><fb-icon name="inbox" /> Demandes de contact</a>
      <a routerLink="/profil" routerLinkActive="current" ariaCurrentWhenActive="page"><fb-icon name="user" /> Profil</a>
    </nav>
  `,
})
export class SpaceNav {}

const numberFormats = new Map<number, Intl.NumberFormat>();
/** French number formatting with the browser's Intl API (no locale data in the bundle). */
@Pipe({ name: 'frNumber' })
export class FrNumber implements PipeTransform {
  transform(value: number | null | undefined, maximumFractionDigits = 1) {
    if (value === null || value === undefined || !Number.isFinite(value)) return '';
    let format = numberFormats.get(maximumFractionDigits);
    if (!format) numberFormats.set(maximumFractionDigits, format = new Intl.NumberFormat('fr-FR', { maximumFractionDigits }));
    return format.format(value);
  }
}

const dayFormat = new Intl.DateTimeFormat('fr-FR', { day: '2-digit', month: '2-digit', year: 'numeric' });
/** Local calendar day of a timestamp, as dd/mm/yyyy. */
@Pipe({ name: 'frDay' })
export class FrDay implements PipeTransform {
  transform(value: string | null | undefined) {
    const date = value ? new Date(value) : null;
    return date && Number.isFinite(date.getTime()) ? dayFormat.format(date) : '';
  }
}
