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
    score: 86.85714285714286, completeness: 70, text: 81, geography: 91, time: 87, visual: null, distanceKm: 0.9, daysElapsed: 1,
    weights: { text: 25 / 70, geography: 0.5, time: 10 / 70, visual: 0 },
  }],
};

function setup(initial: ReturnType<ListingApi['matches']>) {
  const api = {
    matches: vi.fn<ListingApi['matches']>().mockReturnValue(initial),
    retryAnalysis: vi.fn<ListingApi['retryAnalysis']>().mockReturnValue(of({ state: 'PENDING' })),
    retryPhotoAnalysis: vi.fn<ListingApi['retryPhotoAnalysis']>().mockReturnValue(of({ state: 'PENDING' })),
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
  expect(page.querySelector('ol')?.textContent).toContain('86,9 / 100');
  expect(page.textContent).toContain('Complétude 70 %');
  expect(page.textContent).toContain('La propriété de l’objet reste à confirmer');
  expect(page.querySelector('details dl')?.textContent).toContain('Éléments visuels insuffisants · photo absente ou analyse indisponible');
  expect(page.querySelector(`a[href="/annonces/${candidate}"]`)?.textContent).toBe('Porte-clés violet');
  expect(page.querySelector('details summary')?.textContent).toBe('Détail du score');
});

it('explains insufficient visual evidence and displays the remaining normalized weights', async () => {
  setup(of({ ...completed, matches: [{
    ...completed.matches[0], visualEvidence: { matched: 2, compared: 2 },
    weights: { visual: 0, text: 25 / 70, geography: 35 / 70, time: 10 / 70 },
  }] }));
  const harness = await RouterTestingHarness.create(path);
  await harness.fixture.whenStable();
  const page = harness.routeNativeElement!;
  expect(page.querySelector('details dl')?.textContent).toContain('Éléments visuels insuffisants · moins de trois attributs comparables');
  expect(page.querySelector('details dl')?.textContent).toContain('poids effectif 50 %');
  expect(page.textContent).toContain('Complétude 70 %');
});

it('labels weak and unpictured results while keeping their similarity and ranking values distinct', async () => {
  setup(of({ ...completed, matches: [
    { ...completed.matches[0], rankingScore: 82, rankingEvidence: 'DISTINCTIVE_DETAILS_LIMITED' },
    { ...completed.matches[0], listing: { ...completed.matches[0].listing, id: '000000000000000000000003' },
      rankingScore: completed.matches[0].score, rankingEvidence: 'NO_COMPARABLE_VISUAL' },
  ] }));
  const harness = await RouterTestingHarness.create(path);
  await harness.fixture.whenStable();
  const cards = harness.routeNativeElement!.querySelectorAll('ol > li');
  expect(cards[0].textContent).toContain('À vérifier · détails distinctifs insuffisants');
  expect(cards[0].textContent).toContain('Score de classement82 / 100');
  expect(cards[0].textContent).toContain('Similarité86,9 / 100');
  expect(cards[1].textContent).toContain('À vérifier · photo absente ou éléments visuels insuffisants');
  expect(cards[1].textContent).not.toContain('Score de classement');
});

it('explains visual evidence and requires a separate action with a privacy notice to retry a photo', async () => {
  const visual = { ...completed, photoAnalysis: { state: 'FAILED', canRetry: true } as const, matches: [{
    ...completed.matches[0], visual: 75, visualEvidence: { matched: 3, compared: 4 },
    weights: { visual: 0.3, text: 0.25, geography: 0.35, time: 0.1 },
  }] };
  const api = setup(of(visual));
  const harness = await RouterTestingHarness.create(path);
  await harness.fixture.whenStable();
  const page = harness.routeNativeElement!;
  expect(page.textContent).toContain('Analyse du texte terminée.');
  expect(page.textContent).toContain('L’analyse de la photo a échoué.');
  expect(page.textContent).toContain('envoyez la photo sans métadonnées à OpenAI');
  expect(page.querySelector('details dl')?.textContent).toContain('3 critères concordants sur 4 comparables');
  const button = [...page.querySelectorAll('button')].find(item => item.textContent?.includes('Relancer l’analyse de la photo'));
  expect(button).toBeDefined();
  button!.click();
  await harness.fixture.whenStable();
  expect(api.retryPhotoAnalysis).toHaveBeenCalledWith(id);
  expect(api.retryAnalysis).not.toHaveBeenCalled();
});

it('offers the owner a correction link and explains object similarity independently from completeness', async () => {
  const api = setup(of({ ...completed, source: { ...completed.source, objectWarning: 'TEXT_PHOTO_CONFLICT' },
    photoAnalysis: { state: 'COMPLETED', canRetry: false, canUpgrade: true },
    matches: [{ ...completed.matches[0], objectScore: 81 }] }));
  const harness = await RouterTestingHarness.create(path);
  await harness.fixture.whenStable();
  const page = harness.routeNativeElement!;
  expect(page.querySelector(`a[href="/mes-annonces/${id}/modifier"]`)?.textContent).toBe('Modifier mon annonce');
  expect(page.textContent).toContain('Le texte et la photo semblent décrire des types d’objets différents');
  expect(page.textContent).toContain('Similarité de l’objet81 / 100 · texte seul');
  expect(page.textContent).toContain('Complétude 70 %');
  [...page.querySelectorAll('button')].find(button => button.textContent?.includes('Préciser le type d’objet'))?.click();
  await harness.fixture.whenStable();
  expect(api.retryPhotoAnalysis).toHaveBeenCalledWith(id);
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
