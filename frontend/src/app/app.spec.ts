import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { App } from './app';
import { routes } from './app.routes';

describe('App', () => {
  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [App],
      providers: [provideRouter(routes), provideHttpClient(), provideHttpClientTesting()],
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
});
import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
