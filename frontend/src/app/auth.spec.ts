import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { firstValueFrom } from 'rxjs';
import { vi } from 'vitest';
import { AuthService } from './auth.service';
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
    expect(TestBed.inject(Router).url).toBe('/connexion');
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

  it('validates required fields and displays a duplicate-registration error in French', async () => {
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
    http.expectOne('/api/auth/register').flush({}, { status: 409, statusText: 'Conflict' });
    harness.detectChanges();
    expect(page.querySelector('[role=alert]')?.textContent).toContain('Un compte utilise déjà cette adresse');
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
    expect(TestBed.inject(Router).url).toBe('/connexion?session=expiree');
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
