import { Component, input } from '@angular/core';
import { RouterLink } from '@angular/router';

type IconName = 'mark' | 'arrow' | 'eye' | 'eye-off' | 'lock' | 'grid' | 'user' | 'activity' |
  'logout' | 'case' | 'pin' | 'check' | 'scan' | 'mail' | 'refresh';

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
