import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { of, Subject } from 'rxjs';
import { vi } from 'vitest';
import { ListingApi, type Listing, type ListingQuery } from './listing-api';
import { ListingCatalogue } from './listing-catalogue';
import { parisToday, validEventDate } from './listing-calendar';
import { ListingDetail } from './listing-detail';
import { ListingForm } from './listing-form';

const item: Listing = {
  id: '000000000000000000000001', title: 'Trousseau de clés', description: 'Un porte-clés violet',
  eventDate: '2024-02-29', type: 'LOST', status: 'ACTIVE', zoneId: 'LUCIOLES', category: 'KEYS',
  privateDetails: 'Marque confidentielle', createdAt: '2024-03-01T10:00:00Z', updatedAt: '2024-03-01T10:00:00Z',
};
const options = {
  minimumEventDate: '2020-01-01',
  zones: [{ id: 'LUCIOLES', label: 'Site des Lucioles' }],
  categories: [{ id: 'KEYS', label: 'Clés et badges' }],
};

function setup() {
  const notice = signal('');
  const api = {
    notice, takeNotice: () => { const message = notice(); notice.set(''); return message; },
    options: of(options), get: vi.fn(() => of(item)), save: vi.fn(() => of(item)),
    list: vi.fn((query: ListingQuery) => of({ items: [item], page: query.page, limit: 1, total: 2 })),
  };
  TestBed.configureTestingModule({
    providers: [
      provideHttpClient(), provideHttpClientTesting(),
      { provide: ListingApi, useValue: api },
      provideRouter([
        { path: 'annonces', component: ListingCatalogue },
        { path: 'annonces/:id', component: ListingDetail },
        { path: 'mes-annonces/:id', component: ListingDetail, data: { own: true } },
        { path: 'publier', component: ListingForm },
      ]),
    ],
  });
  return api;
}

function setValue(page: HTMLElement, id: string, value: string) {
  const input = page.querySelector<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>('#' + id)!;
  input.value = value;
  input.dispatchEvent(new Event(input instanceof HTMLSelectElement ? 'change' : 'input', { bubbles: true }));
}

it('shows type and French zone labels, applies catalogue filters and advances a page', async () => {
  const api = setup();
  const harness = await RouterTestingHarness.create('/annonces');
  await harness.fixture.whenStable();
  const page = harness.routeNativeElement!;
  expect(page.textContent).toContain('Objet perdu');
  expect(page.textContent).toContain('Site des Lucioles');
  setValue(page, 'listing-search', ' clefs ');
  setValue(page, 'listing-filter-type', 'LOST');
  page.querySelector('form')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
  await harness.fixture.whenStable();
  expect(api.list).toHaveBeenLastCalledWith({ page: 1, type: 'LOST', q: 'clefs' }, false);
  const next = page.querySelector<HTMLButtonElement>('.listing-pagination button:last-child')!;
  const results = page.querySelector('[role=region]');
  const pending = new Subject<{ items: Listing[]; page: number; limit: number; total: number }>();
  api.list.mockReturnValueOnce(pending);
  next.focus();
  next.click();
  expect(document.activeElement).toBe(results);
  await vi.waitFor(() => {
    harness.detectChanges();
    expect(results?.getAttribute('aria-busy')).toBe('true');
    expect(api.list).toHaveBeenLastCalledWith({ page: 2, type: 'LOST', q: 'clefs' }, false);
  });
  pending.next({ items: [item], page: 2, limit: 1, total: 2 });
  pending.complete();
  await harness.fixture.whenStable();
  expect(api.list).toHaveBeenLastCalledWith({ page: 2, type: 'LOST', q: 'clefs' }, false);
  expect(document.activeElement).toBe(results);
  expect(results?.getAttribute('aria-busy')).toBe('false');
  expect(TestBed.inject(Router).url).toBe('/annonces?q=clefs&type=LOST&page=2');
});

it('restores URL-driven search, filter and pagination on direct access and subsequent navigation', async () => {
  const api = setup();
  const harness = await RouterTestingHarness.create('/annonces?q=badge&type=FOUND&page=2');
  await harness.fixture.whenStable();
  expect(api.list).toHaveBeenLastCalledWith({ page: 2, type: 'FOUND', q: 'badge' }, false);
  expect(harness.routeNativeElement?.querySelector<HTMLInputElement>('#listing-search')?.value).toBe('badge');
  await harness.navigateByUrl('/annonces?q=clefs&type=LOST&page=0');
  await harness.fixture.whenStable();
  expect(api.list).toHaveBeenLastCalledWith({ page: 1, type: 'LOST', q: 'clefs' }, false);
  expect(harness.routeNativeElement?.querySelector<HTMLSelectElement>('#listing-filter-type')?.value).toBe('LOST');
});

it('validates dates against the Paris calendar and the API minimum', () => {
  const before = parisToday(new Date('2026-07-04T21:59:59Z'));
  const after = parisToday(new Date('2026-07-04T22:00:00Z'));
  expect(validEventDate('2026-07-05', options.minimumEventDate, before)).toBe(false);
  expect(validEventDate('2026-07-05', options.minimumEventDate, after)).toBe(true);
  expect(validEventDate('2019-12-31', options.minimumEventDate, after)).toBe(false);
  expect(validEventDate('2020-01-01', options.minimumEventDate, after)).toBe(true);
  expect(validEventDate('2025-02-29', options.minimumEventDate, after)).toBe(false);
});

it('preserves the ISO calendar day on cards and detail pages in the runtime timezone', async () => {
  const api = setup();
  const dated = { ...item, eventDate: '2026-12-01' };
  api.list.mockReturnValue(of({ items: [dated], page: 1, limit: 12, total: 1 }));
  api.get.mockReturnValue(of(dated));
  const harness = await RouterTestingHarness.create('/annonces');
  const checkDate = () => {
    const time = harness.routeNativeElement?.querySelector('time');
    expect(time?.getAttribute('datetime')).toBe(dated.eventDate);
    expect(time?.textContent?.trim()).toBe('01/12/2026');
  };
  await harness.fixture.whenStable();
  checkDate();
  await harness.navigateByUrl('/annonces/' + dated.id);
  await harness.fixture.whenStable();
  checkDate();
});

it('keeps private details and controls out of the public view', async () => {
  const api = setup();
  const harness = await RouterTestingHarness.create('/annonces/' + item.id);
  await harness.fixture.whenStable();
  expect(api.get).toHaveBeenLastCalledWith(item.id, false);
  expect(harness.routeNativeElement?.textContent).not.toContain(item.privateDetails);
  expect(harness.routeNativeElement?.querySelector('.listing-controls')).toBeNull();
  await harness.navigateByUrl('/mes-annonces/' + item.id);
  await harness.fixture.whenStable();
  expect(api.get).toHaveBeenLastCalledWith(item.id, true);
  expect(harness.routeNativeElement?.textContent).toContain(item.privateDetails);
});

it('validates the publish form and submits the selected zone ID rather than coordinates', async () => {
  const api = setup();
  const harness = await RouterTestingHarness.create('/publier');
  await harness.fixture.whenStable();
  const page = harness.routeNativeElement!;
  const submit = () => page.querySelector('form')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
  submit();
  harness.detectChanges();
  expect(page.querySelector('#listing-zone-error')?.textContent).toContain('Choisissez une zone');
  expect(api.save).not.toHaveBeenCalled();
  setValue(page, 'listing-title', ' ' + item.title);
  setValue(page, 'listing-description', item.description);
  setValue(page, 'listing-date', item.eventDate);
  setValue(page, 'listing-zone', item.zoneId);
  setValue(page, 'listing-category', item.category);
  submit();
  await harness.fixture.whenStable();
  expect(api.save).toHaveBeenCalledWith({
    title: item.title, description: item.description, eventDate: item.eventDate, zoneId: item.zoneId,
    category: item.category, type: item.type, privateDetails: '',
  }, undefined, undefined);
  expect(TestBed.inject(Router).url).toBe('/mes-annonces/' + item.id);
  expect(harness.routeNativeElement?.querySelector('[role=status]')?.textContent).toContain('publiée');
});
