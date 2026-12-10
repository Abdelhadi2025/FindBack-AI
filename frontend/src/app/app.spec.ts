import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { of } from 'rxjs';
import { App } from './app';
import { routes } from './app.routes';
import { ListingApi } from './listings/listing-api';

describe('App', () => {
  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [App],
      providers: [
        provideRouter(routes), provideHttpClient(), provideHttpClientTesting(),
        { provide: ListingApi, useValue: {
          options: of({ zones: [], categories: [] }),
          list: () => of({ items: [], page: 1, limit: 12, total: 0 }),
        } },
      ],
    })
      .compileComponents();
  });

  it('should create the app', () => {
    const fixture = TestBed.createComponent(App);
    const app = fixture.componentInstance;
    expect(app).toBeTruthy();
  });

  it('renders the FindBack AI home route', async () => {
    const harness = await RouterTestingHarness.create('/');
    expect(harness.routeNativeElement?.querySelector('h1')?.textContent).toBe('Tout n’est pas perdu.');
    expect(harness.routeNativeElement?.querySelector('figure figcaption')?.textContent).toContain('Démonstration');
  });

  it('switches between clearly labelled matching samples', async () => {
    const harness = await RouterTestingHarness.create('/');
    const page = harness.routeNativeElement!;
    const candidates = page.querySelectorAll<HTMLButtonElement>('.candidate-options button');
    expect(candidates[0].getAttribute('aria-pressed')).toBe('true');
    expect(page.querySelector('.preview-result')?.textContent).toContain('Rapprochement plausible');
    candidates[1].click();
    harness.detectChanges();
    expect(candidates[1].getAttribute('aria-pressed')).toBe('true');
    expect(page.querySelector('.preview-result')?.textContent).toContain('Rapprochement écarté');
    expect(page.querySelector('.found strong')?.textContent).toBe('Boîtier noir');
  });

  it('moves focus into the current route without navigating to the base URL', async () => {
    const fixture = TestBed.createComponent(App);
    TestBed.inject(HttpTestingController).expectOne('/api/auth/me')
      .flush({}, { status: 401, statusText: 'Unauthorized' });
    const router = TestBed.inject(Router);
    await router.navigateByUrl('/connexion?session=expiree');
    fixture.detectChanges();
    const link: HTMLAnchorElement = fixture.nativeElement.querySelector('.skip-link');
    const event = new MouseEvent('click', { bubbles: true, cancelable: true });
    link.dispatchEvent(event);
    expect(event.defaultPrevented).toBe(true);
    expect(document.activeElement?.id).toBe('contenu');
    expect(router.url).toBe('/connexion?session=expiree');
  });
});
