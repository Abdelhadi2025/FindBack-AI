import { HttpErrorResponse, HttpEventType, HttpResponse, provideHttpClient, type HttpEvent } from '@angular/common/http';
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
import { ListingPhoto } from './listing-photo';

const item: Listing = {
  id: '000000000000000000000001', title: 'Trousseau de clés', description: 'Un porte-clés violet',
  eventDate: '2024-02-29', type: 'LOST', status: 'ACTIVE', zoneId: 'LUCIOLES', category: 'KEYS',
  privateDetails: 'Marque confidentielle', createdAt: '2024-03-01T10:00:00Z', updatedAt: '2024-03-01T10:00:00Z',
};
const options = {
  minimumEventDate: '2020-01-01',
  photosEnabled: true,
  zones: [{ id: 'LUCIOLES', label: 'Site des Lucioles' }],
  categories: [{ id: 'KEYS', label: 'Clés et badges' }],
};

function setup() {
  const notice = signal('');
  const api = {
    notice, takeNotice: () => { const message = notice(); notice.set(''); return message; },
    options: of(options), get: vi.fn(() => of(item)), save: vi.fn(() => of(item)),
    uploadPhoto: vi.fn<Pick<ListingApi, 'uploadPhoto'>['uploadPhoto']>(),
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
  page.querySelector<HTMLInputElement>('#listing-filter-type-LOST')!.click();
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

it('renders public and owner image sources without exposing storage keys and falls back on load failure', async () => {
  const api = setup();
  const photographed = { ...item, photo: { width: 40, height: 24, bytes: 120, version: 3 } };
  api.list.mockReturnValue(of({ items: [photographed], page: 1, limit: 12, total: 1 }));
  api.get.mockReturnValue(of(photographed));
  const harness = await RouterTestingHarness.create('/annonces');
  await harness.fixture.whenStable();
  const card = harness.routeNativeElement?.querySelector('.listing-card img');
  expect(card?.getAttribute('src')).toBe(`/api/listings/${item.id}/photo?v=3`);
  expect(card?.getAttribute('alt')).toContain(item.title);
  await harness.navigateByUrl('/mes-annonces/' + item.id);
  await harness.fixture.whenStable();
  const image = () => harness.routeNativeElement?.querySelector('.listing-detail img');
  const url = `/api/listings/mine/${item.id}/photo?v=3`;
  expect(image()?.getAttribute('src')).toBe(url);
  vi.useFakeTimers();
  try {
    image()?.dispatchEvent(new Event('error'));
    vi.advanceTimersByTime(500);
    harness.detectChanges();
    expect(image()?.getAttribute('src')).toBe(`${url}&retry=1`);
    image()?.dispatchEvent(new Event('error'));
    vi.advanceTimersByTime(1500);
    harness.detectChanges();
    expect(image()?.getAttribute('src')).toBe(`${url}&retry=2`);
    image()?.dispatchEvent(new Event('error'));
    vi.advanceTimersByTime(5000);
    harness.detectChanges();
    expect(image()).toBeNull();
    expect(harness.routeNativeElement?.textContent).toContain('Photo indisponible');
  } finally {
    vi.useRealTimers();
  }
});

it('cancels stale photo retries when the source changes and does not retry local previews', () => {
  vi.useFakeTimers();
  try {
    const fixture = TestBed.createComponent(ListingPhoto);
    const image = () => fixture.nativeElement.querySelector('img') as HTMLImageElement | null;
    fixture.componentRef.setInput('source', '/api/listings/old/photo?v=1');
    fixture.detectChanges();
    image()!.dispatchEvent(new Event('error'));
    fixture.componentRef.setInput('source', 'blob:http://localhost/preview');
    fixture.detectChanges();
    vi.advanceTimersByTime(2000);
    fixture.detectChanges();
    expect(image()?.getAttribute('src')).toBe('blob:http://localhost/preview');
    image()!.dispatchEvent(new Event('error'));
    fixture.detectChanges();
    expect(image()).toBeNull();
    fixture.componentRef.setInput('source', '/api/listings/new/photo?v=2');
    fixture.detectChanges();
    expect(image()?.getAttribute('src')).toBe('/api/listings/new/photo?v=2');
  } finally {
    vi.useRealTimers();
  }
});

it('previews a dropped photo, reports progress, and retries a failed upload without duplicating the listing', async () => {
  const api = setup();
  const created = { ...item, privateDetails: '' };
  api.save.mockReturnValue(of(created));
  const uploading = new Subject<HttpEvent<{ listing: Listing }>>();
  api.uploadPhoto.mockReturnValueOnce(uploading).mockReturnValueOnce(of(new HttpResponse({ body: { listing: created } })));
  const create = vi.fn(() => 'blob:http://localhost/findback-photo');
  const revoke = vi.fn();
  const NativeUrl = URL;
  vi.stubGlobal('URL', class extends NativeUrl {
    static override createObjectURL = create;
    static override revokeObjectURL = revoke;
  });
  try {
    const harness = await RouterTestingHarness.create('/publier');
    await harness.fixture.whenStable();
    const page = harness.routeNativeElement!;
    const drop = (file: File) => {
      const event = new Event('drop', { bubbles: true, cancelable: true });
      Object.defineProperty(event, 'dataTransfer', { value: { files: [file] } });
      page.querySelector('.photo-drop')!.dispatchEvent(event);
      harness.detectChanges();
    };
    drop(new File(['fake'], 'invalid.svg', { type: 'image/svg+xml' }));
    expect(page.querySelector('#listing-photo-error')?.getAttribute('role')).toBe('alert');
    const file = new File(['image'], 'listing.png', { type: 'image/png' });
    drop(file);
    expect(create).toHaveBeenCalledWith(file);
    expect(page.querySelector('.listing-photo-preview img')?.getAttribute('src')).toContain('blob:');

    setValue(page, 'listing-title', item.title);
    setValue(page, 'listing-description', item.description);
    setValue(page, 'listing-date', item.eventDate);
    setValue(page, 'listing-zone', item.zoneId);
    setValue(page, 'listing-category', item.category);
    const submit = () => page.querySelector('form')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    submit();
    uploading.next({ type: HttpEventType.UploadProgress, loaded: 2, total: 4 });
    harness.detectChanges();
    expect(page.querySelector('progress')?.value).toBe(50);
    uploading.error(new HttpErrorResponse({ status: 503, error: { code: 'PHOTO_STORAGE_UNAVAILABLE' } }));
    harness.detectChanges();
    expect(page.querySelector('.feedback.error')?.textContent).toContain('stockage des photos');
    expect(page.querySelector<HTMLInputElement>('#listing-title')?.value).toBe(item.title);
    expect(page.querySelector('.listing-photo-preview img')).toBeTruthy();
    submit();
    await harness.fixture.whenStable();
    expect(api.save).toHaveBeenCalledTimes(1);
    expect(api.uploadPhoto).toHaveBeenCalledTimes(2);
    expect(revoke).toHaveBeenCalledWith('blob:http://localhost/findback-photo');
  } finally {
    vi.unstubAllGlobals();
  }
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
  expect(harness.routeNativeElement?.querySelector<HTMLInputElement>('#listing-filter-type-LOST')?.checked).toBe(true);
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
    expect(time?.textContent?.trim()).toBe('1 déc. 2026');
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
  expect(harness.routeNativeElement?.querySelector('.contact-listing-action a')?.textContent)
    .toContain('Se connecter pour demander un contact');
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

it('applies the type filter as soon as it changes while keeping the URL as the source of truth', async () => {
  const api = setup();
  const harness = await RouterTestingHarness.create('/annonces?page=3');
  await harness.fixture.whenStable();
  harness.routeNativeElement!.querySelector<HTMLInputElement>('#listing-filter-type-FOUND')!.click();
  await harness.fixture.whenStable();
  expect(api.list).toHaveBeenLastCalledWith({ page: 1, type: 'FOUND', q: '' }, false);
  expect(TestBed.inject(Router).url).toBe('/annonces?type=FOUND');
  expect(harness.routeNativeElement?.textContent).toContain('sur 2');
});

it('keeps unsent search text in the field while changing the type of the applied query', async () => {
  const api = setup();
  const harness = await RouterTestingHarness.create('/annonces?q=badge&page=2');
  const page = harness.routeNativeElement!;
  await harness.fixture.whenStable();
  setValue(page, 'listing-search', 'trousseau');
  page.querySelector<HTMLInputElement>('#listing-filter-type-FOUND')!.click();
  await harness.fixture.whenStable();
  expect(api.list).toHaveBeenLastCalledWith({ page: 1, type: 'FOUND', q: 'badge' }, false);
  expect(TestBed.inject(Router).url).toBe('/annonces?q=badge&type=FOUND');
  expect(page.querySelector<HTMLInputElement>('#listing-search')?.value).toBe('trousseau');

  page.querySelector('form')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
  await harness.fixture.whenStable();
  expect(api.list).toHaveBeenLastCalledWith({ page: 1, type: 'FOUND', q: 'trousseau' }, false);
});
