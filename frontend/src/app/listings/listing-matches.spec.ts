import { HttpErrorResponse, provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { of, throwError } from 'rxjs';
import { vi } from 'vitest';
import { ListingApi, type ListingMatches } from './listing-api';
import { ListingMatchesPage } from './listing-matches';

const id = '000000000000000000000001';
const candidate = '000000000000000000000002';
const path = `/mes-annonces/${id}/rapprochements`;
const completed: ListingMatches = {
  source: { id, title: 'Trousseau de clés', type: 'LOST' },
  analysis: { state: 'COMPLETED', canRetry: false },
  matches: [{
    listing: { id: candidate, title: 'Porte-clés violet', type: 'FOUND', zoneLabel: 'Site des Lucioles', eventDate: '2024-02-29' },
    score: 88.4, completeness: 70, text: 81, geography: 91, time: 87, visual: null, distanceKm: 0.9, daysElapsed: 1,
    weights: { text: 25 / 70, geography: 0.5, time: 10 / 70, visual: 0 },
  }],
};

function setup(initial: ReturnType<ListingApi['matches']>) {
  const api = {
    matches: vi.fn<ListingApi['matches']>().mockReturnValue(initial),
    retryAnalysis: vi.fn<ListingApi['retryAnalysis']>().mockReturnValue(of({ state: 'PENDING' })),
  };
  TestBed.configureTestingModule({ providers: [
    provideHttpClient(), provideHttpClientTesting(),
    { provide: ListingApi, useValue: api },
    provideRouter([{ path: 'mes-annonces/:id/rapprochements', component: ListingMatchesPage }]),
  ] });
  return api;
}

it('presents the actual criteria, availability and public candidate link separately from ownership', async () => {
  setup(of(completed));
  const harness = await RouterTestingHarness.create(path);
  await harness.fixture.whenStable();
  const page = harness.routeNativeElement!;
  expect(page.querySelector('h1')?.textContent).toBe('Rapprochements');
  expect(page.querySelector('ol')?.textContent).toContain('88,4 / 100');
  expect(page.textContent).toContain('Complétude 70 %');
  expect(page.textContent).toContain('La propriété de l’objet reste à confirmer');
  expect(page.querySelector('details dl')?.textContent).toContain('Critère visuelIndisponible');
  expect(page.querySelector(`a[href="/annonces/${candidate}"]`)?.textContent).toBe('Porte-clés violet');
  expect(page.querySelector('details summary')?.textContent).toBe('Détail du score');
});

it('offers a retry only for eligible analysis, reloads the ranking and renders a genuine empty state', async () => {
  const api = setup(of({ ...completed, analysis: { state: 'FAILED', canRetry: true }, matches: [] }));
  const harness = await RouterTestingHarness.create(path);
  await harness.fixture.whenStable();
  const page = harness.routeNativeElement!;
  expect(page.querySelector('[role=status]')?.textContent).toContain('a échoué');
  api.matches.mockReturnValue(of({ ...completed, matches: [] }));
  page.querySelector<HTMLButtonElement>('.match-analysis button.primary')?.click();
  await harness.fixture.whenStable();
  expect(api.retryAnalysis).toHaveBeenCalledWith(id);
  expect(page.textContent).toContain('Aucun rapprochement pour le moment');
  expect(page.querySelector('.match-analysis button.primary')).toBeNull();
});

it('shows a safe access error and no candidate data when a listing is unavailable', async () => {
  setup(throwError(() => new HttpErrorResponse({ status: 404 })));
  const harness = await RouterTestingHarness.create(path);
  await harness.fixture.whenStable();
  const page = harness.routeNativeElement!;
  expect(page.querySelector('[role=alert]')?.textContent).toContain('introuvable');
  expect(page.querySelector('ol')).toBeNull();
});

it('explains quota deferral and the next eligible time without offering a retry', async () => {
  const api = setup(of({ ...completed, analysis: { state: 'PENDING', canRetry: false,
    deferredReason: 'QUOTA', nextEligibleAt: '2026-03-17T00:00:00.000Z' }, matches: [] }));
  const harness = await RouterTestingHarness.create(path);
  await harness.fixture.whenStable();
  const page = harness.routeNativeElement!;
  expect(page.querySelector('[role=status]')?.textContent).toContain('Le quota quotidien d’analyse est atteint.');
  expect(page.querySelector('[role=status]')?.textContent).toContain('17 mars 2026 à 00:00 UTC');
  expect(page.querySelector('.match-analysis button.primary')).toBeNull();
  expect(api.matches).toHaveBeenCalledTimes(1);
});
