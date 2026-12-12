import { HttpErrorResponse } from '@angular/common/http';
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, provideRouter } from '@angular/router';
import { of, throwError } from 'rxjs';
import { expect, it, vi } from 'vitest';
import { AccountPage } from './account-page';
import { AuthService } from './auth.service';
import { ContactApi } from './contacts/contact-api';
import { ListingApi, type Listing } from './listings/listing-api';

const account = { id: '000000000000000000000001', email: 'demonstration@example.test' };
const listing = (id: string, status: Listing['status'], title: string): Listing => ({
  id, status, title, description: 'Description', category: 'KEYS', type: 'LOST', zoneId: 'LUCIOLES',
  eventDate: '2026-12-08', createdAt: '2026-12-08T10:00:00Z', updatedAt: '2026-12-08T10:00:00Z',
});

function setup(profile = false) {
  const listings = { list: vi.fn<ListingApi['list']>() };
  const contacts = { list: vi.fn<ContactApi['list']>() };
  TestBed.configureTestingModule({
    providers: [
      provideRouter([]),
      { provide: ActivatedRoute, useValue: { snapshot: { data: { profile } } } },
      { provide: AuthService, useValue: { user: signal(account), sessionEnded: signal(false) } },
      { provide: ListingApi, useValue: listings },
      { provide: ContactApi, useValue: contacts },
    ],
  });
  return { listings, contacts };
}

it('summarises the dashboard with read-only API data and the API total only', async () => {
  const { listings, contacts } = setup();
  listings.list.mockReturnValue(of({
    items: [listing('a1', 'ACTIVE', 'Clés bleues'), listing('a2', 'CLOSED', 'Gourde verte')], page: 1, limit: 9, total: 12,
  }));
  contacts.list.mockReturnValue(of({ requests: [{
    id: 'r1', direction: 'incoming', sourceTitle: 'Clés trouvées', targetTitle: 'Clés bleues', status: 'PENDING', createdAt: '2026-12-11T09:00:00Z',
  }], next: 'cursor' }));
  const fixture = TestBed.createComponent(AccountPage);
  await fixture.whenStable();
  const root = fixture.nativeElement as HTMLElement;
  expect(listings.list).toHaveBeenCalledWith({ page: 1, type: '', q: '' }, true);
  expect(contacts.list).toHaveBeenCalledWith('incoming');
  expect(root.textContent).toContain('12 au total');
  expect(root.textContent).toContain('Clés bleues');
  expect(root.textContent).toContain('Clôturée');
  // Matches are offered only for active listings.
  expect(root.querySelectorAll('a[href$="/rapprochements"]').length).toBe(1);
  expect(root.textContent).toContain('Les plus récentes');
  expect(root.textContent).toContain('En attente');
  // No invented request count: only the listed items are shown.
  expect(root.textContent).not.toMatch(/\d+ demandes?/);
  expect(root.querySelector('h1')?.textContent).toBe('Tableau de bord');
});

it('shows empty and error states with a retry, and keeps logout available', async () => {
  const { listings, contacts } = setup();
  listings.list.mockReturnValue(of({ items: [], page: 1, limit: 9, total: 0 }));
  contacts.list.mockReturnValueOnce(throwError(() => new HttpErrorResponse({ status: 503 })))
    .mockReturnValue(of({ requests: [], next: null }));
  const fixture = TestBed.createComponent(AccountPage);
  await fixture.whenStable();
  const root = fixture.nativeElement as HTMLElement;
  expect(root.textContent).toContain('Vous n’avez pas encore d’annonce');
  expect(root.querySelector('[role=alert]')?.textContent).toContain('momentanément indisponibles');
  [...root.querySelectorAll('button')].find(button => button.textContent?.includes('Réessayer'))!.click();
  await fixture.whenStable();
  expect(contacts.list).toHaveBeenCalledTimes(2);
  expect(root.textContent).toContain('Aucune demande reçue pour le moment');
  expect([...root.querySelectorAll('button')].some(button => button.textContent?.includes('Se déconnecter'))).toBe(true);
});

it('makes no summary request on the profile page', async () => {
  const { listings, contacts } = setup(true);
  const fixture = TestBed.createComponent(AccountPage);
  await fixture.whenStable();
  expect(listings.list).not.toHaveBeenCalled();
  expect(contacts.list).not.toHaveBeenCalled();
  expect((fixture.nativeElement as HTMLElement).textContent).toContain(account.email);
});
