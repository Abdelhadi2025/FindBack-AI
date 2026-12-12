import { HttpErrorResponse } from '@angular/common/http';
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { of, throwError } from 'rxjs';
import { beforeEach, afterEach, expect, it, vi } from 'vitest';
import { AuthService } from '../auth.service';
import { loginReturnUrl } from '../auth.guard';
import { ContactApi, type ContactDetail } from './contact-api';
import { ContactRequestDialog } from './contact-request-dialog';
import { ContactRequestsPage } from './contact-requests-page';

const account = { id: '000000000000000000000001', email: 'demonstration@example.test' };
const source = { id: '000000000000000000000002', title: 'Objet perdu' };
const target = { id: '000000000000000000000003', title: 'Objet trouvé' };
const detail: ContactDetail = {
  id: '000000000000000000000004', direction: 'incoming', status: 'PENDING',
  sourceTitle: source.title, targetTitle: target.title, createdAt: '2024-02-29T00:00:00Z',
  message: '<img src=x onerror=alert(1)>', evidence: '<b>Indice</b>', sharingOwnEmail: false, listingsUnavailable: false,
};

beforeEach(() => {
  Object.defineProperty(HTMLDialogElement.prototype, 'showModal', { configurable: true, value: function (this: HTMLDialogElement) {
    this.setAttribute('open', '');
    this.querySelector<HTMLElement>('[autofocus]')?.focus();
  } });
  Object.defineProperty(HTMLDialogElement.prototype, 'close', { configurable: true, value: function (this: HTMLDialogElement) {
    this.removeAttribute('open');
    this.dispatchEvent(new Event('close'));
  } });
});
afterEach(() => {
  Reflect.deleteProperty(HTMLDialogElement.prototype, 'showModal');
  Reflect.deleteProperty(HTMLDialogElement.prototype, 'close');
});

function setup() {
  const api = {
    sources: vi.fn<ContactApi['sources']>().mockReturnValue(of({ sources: [source] })),
    send: vi.fn<ContactApi['send']>().mockReturnValue(of({ id: detail.id })),
    list: vi.fn<ContactApi['list']>().mockImplementation(direction => of({ requests: direction === 'incoming' ? [detail] : [], next: null })),
    get: vi.fn<ContactApi['get']>().mockReturnValue(of(detail)),
    decide: vi.fn<ContactApi['decide']>().mockReturnValue(of({})),
  };
  TestBed.configureTestingModule({ providers: [provideRouter([]), { provide: ContactApi, useValue: api },
    { provide: AuthService, useValue: { user: signal(account), sessionEnded: signal(false) } }] });
  return api;
}

it('opens the listing contact form with a safety warning and explicit, unchecked email consent', async () => {
  const api = setup();
  const fixture = TestBed.createComponent(ContactRequestDialog);
  fixture.detectChanges();
  fixture.componentInstance.open(target);
  await fixture.whenStable();
  const root = fixture.nativeElement as HTMLElement;
  expect(api.sources).toHaveBeenCalledWith(target.id);
  const checkbox = root.querySelector<HTMLInputElement>('input[type=checkbox]')!;
  expect(checkbox.checked).toBe(false);
  expect(checkbox.labels![0].textContent).toContain(account.email);
  expect(checkbox.labels![0].textContent).toContain('uniquement s’il l’accepte');
  expect(root.textContent).toContain('Évitez les informations personnelles sensibles');
  const message = root.querySelector('textarea')!;
  message.value = 'Je pense avoir retrouvé votre objet.';
  const form = root.querySelector('form')!;
  form.dispatchEvent(new Event('submit', { cancelable: true }));
  await fixture.whenStable();
  expect(api.send.mock.calls[0][0]).toEqual({
    accountId: account.id, sourceListing: source.id, targetListing: target.id, message: message.value, evidence: '',
  });
  expect(root.textContent).toContain('Demande envoyée');
  root.querySelector('dialog')!.close();
  fixture.componentInstance.open(target, source);
  await fixture.whenStable();
  const consent = root.querySelector<HTMLInputElement>('input[type=checkbox]')!;
  expect(consent.checked).toBe(false);
  consent.checked = true;
  root.querySelector('textarea')!.value = 'Bonjour';
  root.querySelector('form')!.dispatchEvent(new Event('submit', { cancelable: true }));
  expect(api.send.mock.calls[1][0].shareEmail).toBe(account.email);
  expect(api.sources).toHaveBeenCalledTimes(1);
});

it('renders messages and evidence as literal text and explains acceptance without a channel', async () => {
  const api = setup();
  const fixture = TestBed.createComponent(ContactRequestsPage);
  await fixture.whenStable();
  const root = fixture.nativeElement as HTMLElement;
  root.querySelector<HTMLButtonElement>('.contact-row')!.click();
  await fixture.whenStable();
  expect(root.textContent).toContain(detail.message);
  expect(root.textContent).toContain(detail.evidence);
  expect(root.querySelector('.contact-text img,.contact-text b')).toBeNull();
  root.querySelector<HTMLButtonElement>('button.primary')!.click();
  await fixture.whenStable();
  const checkbox = root.querySelector<HTMLInputElement>('dialog input')!;
  expect(checkbox.checked).toBe(false);
  expect(checkbox.labels![0].textContent).toContain('avec l’expéditeur');
  expect(document.activeElement?.textContent).toBe('Retour');
  api.get.mockReturnValue(of({ ...detail, status: 'ACCEPTED' }));
  root.querySelector('dialog form')!.dispatchEvent(new Event('submit', { cancelable: true }));
  await fixture.whenStable();
  expect(api.decide).toHaveBeenCalledWith(detail.id, 'accept', account.id, undefined);
  expect(root.textContent).toContain('L’acceptation seule ne permet pas de poursuivre la conversation.');
  Array.from(root.querySelectorAll('button')).find(button => button.textContent === 'Envoyées')!.click();
  await fixture.whenStable();
  expect(root.textContent).toContain('Aucune demande envoyée.');
});

it('presents the verification requirement with a profile link and safe login return paths', async () => {
  const api = setup();
  api.list.mockReturnValue(throwError(() => new HttpErrorResponse({ status: 403, error: { code: 'EMAIL_VERIFICATION_REQUIRED' } })));
  const fixture = TestBed.createComponent(ContactRequestsPage);
  await fixture.whenStable();
  const root = fixture.nativeElement as HTMLElement;
  expect(root.querySelector('[role=alert]')?.textContent).toContain('Vérifiez votre adresse e-mail');
  expect(root.querySelector('a[href="/profil"]')).not.toBeNull();
  expect(loginReturnUrl('/demandes-de-contact')).toBe('/demandes-de-contact');
  expect(loginReturnUrl('/annonces/' + target.id)).toBe('/annonces/' + target.id);
  expect(loginReturnUrl('/annonces/externe')).toBeNull();
});

it('brings the selected request into view on a single-column layout', async () => {
  setup();
  const scroll = vi.fn();
  const matchMedia = vi.fn((query: string) => ({ matches: query.includes('max-width') }) as MediaQueryList);
  vi.stubGlobal('matchMedia', matchMedia);
  Object.defineProperty(HTMLElement.prototype, 'scrollIntoView', { configurable: true, value: scroll });
  try {
    const fixture = TestBed.createComponent(ContactRequestsPage);
    await fixture.whenStable();
    const root = fixture.nativeElement as HTMLElement;
    root.querySelector<HTMLButtonElement>('.contact-row')!.click();
    await fixture.whenStable();
    expect(scroll).toHaveBeenCalledWith({ behavior: 'smooth', block: 'start' });
    expect(document.activeElement).toBe(root.querySelector('.contact-detail'));
    expect(root.querySelector('.contact-row')?.getAttribute('aria-pressed')).toBe('true');
  } finally {
    vi.unstubAllGlobals();
    Reflect.deleteProperty(HTMLElement.prototype, 'scrollIntoView');
  }
});
