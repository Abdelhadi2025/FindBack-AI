import { Location } from '@angular/common';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { routes } from './app.routes';

const token = 'A'.repeat(43);
const email = 'person@example.test';
const password = 'Mot de passe synthétique';
const nextTurn = () => new Promise(resolve => setTimeout(resolve, 0));

describe('E-mails de compte', () => {
  let http: HttpTestingController;
  beforeEach(() => {
    TestBed.configureTestingModule({ providers: [provideRouter(routes), provideHttpClient(), provideHttpClientTesting()] });
    http = TestBed.inject(HttpTestingController);
  });
  afterEach(() => http.verify());

  function input(page: HTMLElement, id: string, value: string) {
    const control = page.querySelector<HTMLInputElement>('#' + id)!;
    control.value = value;
    control.dispatchEvent(new Event('input'));
  }
  function submit(page: HTMLElement) {
    page.querySelector('form')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
  }

  it('uses the generic registration receipt and takes the user to sign-in', async () => {
    const harness = await RouterTestingHarness.create('/inscription');
    const page = harness.routeNativeElement!;
    input(page, 'email', email);
    input(page, 'password', password);
    submit(page);
    http.expectOne('/api/auth/register').flush({ accepted: true, emailVerificationAvailable: true }, { status: 202, statusText: 'Accepted' });
    await nextTurn();
    expect(TestBed.inject(Router).url).toBe('/connexion?session=inscription');
    expect(harness.routeNativeElement?.textContent).toContain('Si votre inscription a abouti');
  });

  it('explains the generic recovery response in French', async () => {
    const harness = await RouterTestingHarness.create('/mot-de-passe-oublie');
    const page = harness.routeNativeElement!;
    input(page, 'recovery-email', email);
    submit(page);
    const request = http.expectOne('/api/auth/password/forgot');
    expect(request.request.body).toEqual({ email });
    request.flush({ accepted: true }, { status: 202, statusText: 'Accepted' });
    harness.detectChanges();
    expect(page.querySelector('[role=status]')?.textContent).toContain('Si un compte correspond');
  });

  it('scrubs the fragment and checks password confirmation before posting the reset', async () => {
    const harness = await RouterTestingHarness.create('/reinitialiser-mot-de-passe#' + token);
    const page = harness.routeNativeElement!;
    expect(TestBed.inject(Location).path(true)).not.toContain(token);
    http.expectNone('/api/auth/password/reset');
    input(page, 'new-password', password);
    input(page, 'confirm-password', 'incorrect');
    submit(page);
    harness.detectChanges();
    expect(page.textContent).toContain('Les deux mots de passe doivent correspondre.');
    http.expectNone('/api/auth/password/reset');
    input(page, 'confirm-password', password);
    submit(page);
    const request = http.expectOne('/api/auth/password/reset');
    expect(request.request.body).toEqual({ token, password });
    request.flush(null, { status: 204, statusText: 'No Content' });
    harness.detectChanges();
    expect(page.querySelector('[role=status]')?.textContent).toContain('Votre mot de passe a été modifié');
  });

  it('requires an explicit action to verify and offers resend on the profile', async () => {
    const harness = await RouterTestingHarness.create('/verifier-email#' + token);
    const page = harness.routeNativeElement!;
    http.expectNone('/api/auth/verification/confirm');
    submit(page);
    const verify = http.expectOne('/api/auth/verification/confirm');
    expect(verify.request.body).toEqual({ token });
    verify.flush({ user: { id: 'fixture', email, emailVerified: true } });
    harness.detectChanges();
    expect(page.querySelector('[role=status]')?.textContent).toContain('Votre adresse e-mail est vérifiée');

    const navigation = harness.navigateByUrl('/profil');
    await nextTurn();
    http.expectOne('/api/auth/me').flush({ user: { id: 'fixture', email, emailVerified: false, emailVerificationAvailable: true } });
    await navigation;
    const profile = harness.routeNativeElement!;
    [...profile.querySelectorAll('button')].find(button => button.textContent?.includes('Renvoyer le lien'))!.click();
    http.expectOne('/api/auth/verification/resend').flush({ accepted: true }, { status: 202, statusText: 'Accepted' });
    harness.detectChanges();
    expect(profile.querySelector('[role=status]')?.textContent).toContain('Si un nouvel envoi est possible');
  });
});
