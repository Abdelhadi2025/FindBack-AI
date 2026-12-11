import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { firstValueFrom } from 'rxjs';
import { vi } from 'vitest';
import { AuthService } from './auth.service';
import { loginReturnUrl } from './auth.guard';
import { routes } from './app.routes';

const user = { id: 'test-user', email: 'person@example.test' };
const password = 'Mot de passe de test';
const nextTurn = () => new Promise(resolve => setTimeout(resolve, 0));

describe('Authentification', () => {
  let http: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [provideRouter(routes), provideHttpClient(), provideHttpClientTesting()],
    });
    http = TestBed.inject(HttpTestingController);
  });
  afterEach(() => http.verify());

  it('uses the same-origin API and updates account state after login and logout', async () => {
    const auth = TestBed.inject(AuthService);
    const login = firstValueFrom(auth.authenticate('login', { email: user.email, password }));
    const loginRequest = http.expectOne({ method: 'POST', url: '/api/auth/login' });
    expect(loginRequest.request.body.email).toBe(user.email);
    loginRequest.flush({ user });
    await login;
    expect(auth.user()).toEqual(user);

    const logout = firstValueFrom(auth.logout());
    http.expectOne({ method: 'POST', url: '/api/auth/logout' }).flush(null, { status: 204, statusText: 'No Content' });
    await logout;
    expect(auth.user()).toBeNull();
  });

  it('redirects an anonymous visitor away from a protected page', async () => {
    const harness = await RouterTestingHarness.create();
    const navigation = harness.navigateByUrl('/tableau-de-bord');
    await nextTurn();
    http.expectOne('/api/auth/me').flush({}, { status: 401, statusText: 'Unauthorized' });
    await navigation;
    expect(TestBed.inject(Router).url).toBe('/connexion?returnTo=%2Ftableau-de-bord');
    expect(harness.routeNativeElement?.querySelector('h1')?.textContent).toBe('Connexion');
  });

  it('renders the authenticated profile and redirects to sign-in after logout', async () => {
    const harness = await RouterTestingHarness.create();
    const navigation = harness.navigateByUrl('/profil');
    await nextTurn();
    http.expectOne('/api/auth/me').flush({ user });
    await navigation;
    expect(harness.routeNativeElement?.textContent).toContain(user.email);
    harness.routeNativeElement?.querySelector('button')?.click();
    http.expectOne('/api/auth/logout').flush(null, { status: 204, statusText: 'No Content' });
    await nextTurn();
    expect(TestBed.inject(Router).url).toBe('/connexion');
  });

  it('validates required fields and handles the generic registration receipt with email disabled', async () => {
    const harness = await RouterTestingHarness.create('/inscription');
    const page = harness.routeNativeElement!;
    const form = page.querySelector('form')!;
    const submit = () => form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    submit();
    harness.detectChanges();
    expect(page.querySelector('#email-error')?.textContent).toContain('adresse e-mail valide');
    http.expectNone('/api/auth/register');

    for (const [id, value] of [['email', user.email], ['password', password]]) {
      const input = page.querySelector<HTMLInputElement>('#' + id)!;
      input.value = value;
      input.dispatchEvent(new Event('input'));
    }
    submit();
    harness.detectChanges();
    expect(page.querySelector('button[type=submit]')?.textContent).toContain('Création en cours');
    http.expectOne('/api/auth/register').flush({ accepted: true, emailVerificationAvailable: false }, { status: 202, statusText: 'Accepted' });
    await nextTurn();
    expect(harness.routeNativeElement?.querySelector('[role=status]')?.textContent).toContain('vous pouvez maintenant vous connecter');
  });

  it('reveals and masks passwords without submitting the form', async () => {
    const harness = await RouterTestingHarness.create('/connexion');
    const page = harness.routeNativeElement!;
    const input = page.querySelector<HTMLInputElement>('#password')!;
    const toggle = page.querySelector<HTMLButtonElement>('[aria-controls=password]')!;
    expect(input.type).toBe('password');
    toggle.click();
    harness.detectChanges();
    expect(input.type).toBe('text');
    expect(toggle.getAttribute('aria-label')).toBe('Masquer le mot de passe');
    toggle.click();
    harness.detectChanges();
    expect(input.type).toBe('password');
    http.expectNone('/api/auth/login');
  });

  it('shows a clear message when the server reports an expired session', async () => {
    const harness = await RouterTestingHarness.create();
    const navigation = harness.navigateByUrl('/profil');
    await nextTurn();
    http.expectOne('/api/auth/me').flush({ code: 'SESSION_EXPIRED' }, {
      status: 401, statusText: 'Unauthorized',
    });
    await navigation;
    expect(TestBed.inject(Router).url).toBe('/connexion?returnTo=%2Fprofil&session=expiree');
    expect(harness.routeNativeElement?.querySelector('[role=status]')?.textContent).toContain('Votre session a expiré');
  });

  it('ends a known session at its server-provided deadline without polling', async () => {
    vi.useFakeTimers();
    try {
      const auth = TestBed.inject(AuthService);
      const session = firstValueFrom(auth.checkSession());
      http.expectOne('/api/auth/me').flush({ user }, { headers: { 'X-Session-Ttl': '2' } });
      await session;
      vi.advanceTimersByTime(1999);
      expect(auth.user()).toEqual(user);
      vi.advanceTimersByTime(1);
      expect(auth.user()).toBeNull();
      expect(auth.sessionEnded()).toBe(true);
      http.expectNone('/api/auth/me');
    } finally {
      vi.useRealTimers();
    }
  });

  it('renews only after activity near the deadline and observes the server absolute limit', async () => {
    vi.useFakeTimers();
    try {
      const auth = TestBed.inject(AuthService);
      const session = firstValueFrom(auth.checkSession());
      http.expectOne('/api/auth/me').flush({ user }, { headers: { 'X-Session-Ttl': '900', 'X-Session-Renewable': 'true' } });
      await session;
      const activity = () => document.dispatchEvent(new Event('keydown'));
      activity();
      http.expectNone('/api/auth/renew');
      vi.advanceTimersByTime(600_000);
      http.expectNone('/api/auth/renew');
      activity();
      activity();
      http.expectOne({ method: 'POST', url: '/api/auth/renew' }).flush({ user }, {
        headers: { 'X-Session-Ttl': '500', 'X-Session-Renewable': 'false' },
      });
      vi.advanceTimersByTime(499_000);
      activity();
      http.expectNone('/api/auth/renew');
      expect(auth.user()).toEqual(user);
      vi.advanceTimersByTime(1000);
      expect(auth.sessionEnded()).toBe(true);
    } finally {
      vi.useRealTimers();
    }
  });

  it('allows only validated relative return destinations and resumes a protected page after login', async () => {
    for (const unsafe of ['//example.test', 'https://example.test', '/%2fexample.test', '/\\example.test',
      '/connexion', '/profil/../connexion', '/profil(aux:other)', '/profil;url=elsewhere']) {
      expect(loginReturnUrl(unsafe)).toBeNull();
    }
    expect(loginReturnUrl('/mes-annonces?type=FOUND&page=2')).toBe('/mes-annonces?type=FOUND&page=2');
    const harness = await RouterTestingHarness.create('/connexion?returnTo=%2Fprofil');
    const page = harness.routeNativeElement!;
    for (const [id, value] of [['email', user.email], ['password', password]]) {
      const input = page.querySelector<HTMLInputElement>('#' + id)!;
      input.value = value;
      input.dispatchEvent(new Event('input'));
    }
    page.querySelector('form')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    http.expectOne('/api/auth/login').flush({ user });
    await nextTurn();
    http.expectOne('/api/auth/me').flush({ user });
    await harness.fixture.whenStable();
    expect(TestBed.inject(Router).url).toBe('/profil');
  });

  it('keeps unsaved listing values in the editor after a 401 and allows same-account reauthentication', async () => {
    const storage = vi.spyOn(Storage.prototype, 'setItem');
    try {
      const harness = await RouterTestingHarness.create();
      const navigation = harness.navigateByUrl('/publier');
      await nextTurn();
      http.expectOne('/api/auth/me').flush({ user });
      await navigation;
      http.expectOne('/api/listings/options').flush({
        minimumEventDate: '2020-01-01', zones: [{ id: 'LUCIOLES', label: 'Site des Lucioles' }],
        categories: [{ id: 'KEYS', label: 'Clés' }],
      });
      await harness.fixture.whenStable();
      const page = harness.routeNativeElement!;
      const values = {
        'listing-title': 'Mon brouillon', 'listing-description': 'Une description locale',
        'listing-private': 'Repère privé', 'listing-category': 'KEYS', 'listing-zone': 'LUCIOLES', 'listing-date': '2024-02-29',
      };
      const field = (id: string) => page.querySelector<HTMLInputElement>('#' + id)!;
      const write = (id: string, value: string) => {
        const element = field(id);
        element.value = value;
        element.dispatchEvent(new Event(element.tagName === 'SELECT' ? 'change' : 'input', { bubbles: true }));
      };
      const save = () => page.querySelectorAll('form')[page.querySelectorAll('form').length - 1]
        .dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
      for (const [id, value] of Object.entries(values)) write(id, value);
      save();
      const invalid = http.expectOne({ method: 'POST', url: '/api/listings' });
      expect(invalid.request.headers.get('X-Expected-Account')).toBe(user.id);
      invalid.flush({ code: 'SESSION_EXPIRED' }, { status: 401, statusText: 'Unauthorized' });
      await harness.fixture.whenStable();
      expect(TestBed.inject(Router).url).toBe('/publier');
      for (const [id, value] of Object.entries(values)) expect(field(id).value).toBe(value);
      expect(page.querySelector<HTMLButtonElement>('.listing-controls button')?.disabled).toBe(true);

      const reauthenticate = () => {
        write('listing-reauth-password', password);
        field('listing-reauth-password').form!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
        return http.expectOne('/api/auth/login');
      };
      const wrong = reauthenticate();
      expect(wrong.request.body.email).toBe(user.email);
      wrong.flush({ user: { ...user, id: 'different-account' } });
      await harness.fixture.whenStable();
      expect(page.querySelector('#listing-reauth-error')).toBeTruthy();
      reauthenticate().flush({ user });
      await harness.fixture.whenStable();
      expect(page.querySelector('fb-listing-reauth')).toBeNull();
      for (const [id, value] of Object.entries(values)) expect(field(id).value).toBe(value);
      save();
      const retry = http.expectOne({ method: 'POST', url: '/api/listings' });
      expect(retry.request.body.privateDetails).toBe(values['listing-private']);
      retry.flush({}, { status: 503, statusText: 'Service Unavailable' });
      expect(storage).not.toHaveBeenCalled();
    } finally {
      storage.mockRestore();
    }
  });

  it('shows that browser logout succeeded but server revocation is unconfirmed', async () => {
    const harness = await RouterTestingHarness.create();
    const navigation = harness.navigateByUrl('/profil');
    await nextTurn();
    http.expectOne('/api/auth/me').flush({ user });
    await navigation;
    harness.routeNativeElement?.querySelector('button')?.click();
    http.expectOne('/api/auth/logout').flush({ code: 'SESSION_REVOCATION_UNCONFIRMED' }, {
      status: 503, statusText: 'Service Unavailable',
    });
    await nextTurn();
    expect(TestBed.inject(AuthService).user()).toBeNull();
    expect(TestBed.inject(Router).url).toBe('/connexion?session=deconnexion-locale');
    expect(harness.routeNativeElement?.querySelector('[role=status]')?.textContent).toContain('révocation sur le serveur');
  });
});
