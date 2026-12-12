import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { expect, it, vi } from 'vitest';
import angularConfig from '../../angular.json';
import { App } from './app';
import { analysisChip } from './listings/listing-matches';
import { CalendarDate } from './listings/listing-ui';
import { statusLabels, statusTones } from './contacts/contact-api';
import { FrDay, FrNumber, StatusChip } from './ui';

@Component({ template: '' })
class Blank {}

it('renders a status chip as visible text with a tone attribute', () => {
  const fixture = TestBed.createComponent(StatusChip);
  fixture.componentRef.setInput('label', 'Terminée');
  fixture.componentRef.setInput('tone', 'success');
  fixture.detectChanges();
  const host = fixture.nativeElement as HTMLElement;
  expect(host.textContent?.trim()).toBe('Terminée');
  expect(host.getAttribute('data-tone')).toBe('success');
  expect(host.getAttribute('role')).toBeNull();
  expect(host.querySelector('.chip-dot')?.getAttribute('aria-hidden')).toBe('true');
});

it('maps every analysis state to a short label without hiding failures', () => {
  expect(analysisChip('COMPLETED')).toEqual({ label: 'Terminée', tone: 'success' });
  expect(analysisChip('PROCESSING')).toEqual({ label: 'En cours', tone: 'progress' });
  expect(analysisChip('PENDING')).toEqual({ label: 'En attente', tone: 'progress' });
  expect(analysisChip('FAILED')).toEqual({ label: 'Échec', tone: 'danger' });
  expect(analysisChip('PENDING', 'QUOTA')).toEqual({ label: 'Différée', tone: 'neutral' });
  expect(analysisChip('NO_PHOTO').label).toBe('Sans photo');
  expect(analysisChip('UNAVAILABLE').label).toBe('Indisponible');
  expect(analysisChip('NOT_REQUESTED').label).toBe('À lancer');
  expect(Object.keys(statusTones)).toEqual(Object.keys(statusLabels));
});

it('formats numbers, days and civil dates in French without time zone drift', () => {
  const number = new FrNumber();
  expect(number.transform(35.714, 1)).toBe('35,7');
  expect(number.transform(92.98, 0)).toBe('93');
  expect(number.transform(null)).toBe('');
  expect(new FrDay().transform('2026-12-11T12:00:00Z')).toBe('11/12/2026');
  expect(new FrDay().transform('invalide')).toBe('');
  const date = new CalendarDate();
  expect(date.transform('2026-12-01')).toBe('01/12/2026');
  expect(date.transform('2026-12-01', 'long')).toBe('1 déc. 2026');
  expect(date.transform('2024-02-29', 'long')).toBe('29 févr. 2024');
});

it('opens the mobile menu, closes it with Escape and on navigation, and restores focus', async () => {
  TestBed.configureTestingModule({
    providers: [provideRouter([{ path: '', component: Blank }, { path: 'annonces', component: Blank }]),
      provideHttpClient(), provideHttpClientTesting()],
  });
  const fixture = TestBed.createComponent(App);
  TestBed.inject(HttpTestingController).expectOne('/api/auth/me').flush({}, { status: 401, statusText: 'Unauthorized' });
  fixture.detectChanges();
  const root = fixture.nativeElement as HTMLElement;
  const toggle = root.querySelector<HTMLButtonElement>('.menu-toggle')!;
  expect(toggle.getAttribute('aria-expanded')).toBe('false');
  expect(root.querySelector('#site-menu')).toBeNull();

  toggle.click();
  fixture.detectChanges();
  expect(toggle.getAttribute('aria-expanded')).toBe('true');
  expect(toggle.getAttribute('aria-label')).toBe('Fermer le menu');
  expect(root.querySelector('#site-menu')?.textContent).toContain('Créer un compte');

  document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
  fixture.detectChanges();
  expect(root.querySelector('#site-menu')).toBeNull();
  expect(document.activeElement).toBe(toggle);

  toggle.click();
  fixture.detectChanges();
  await TestBed.inject(Router).navigateByUrl('/annonces');
  fixture.detectChanges();
  expect(root.querySelector('#site-menu')).toBeNull();
  expect(root.querySelector('.site-footer nav')?.textContent).toContain('État du service');
});

it('closes the mobile menu at the desktop breakpoint and keeps it closed when returning to mobile', () => {
  const media = new EventTarget();
  const original = Object.getOwnPropertyDescriptor(window, 'matchMedia');
  const matchMedia = vi.fn(() => media);
  Object.defineProperty(window, 'matchMedia', { configurable: true, value: matchMedia });
  try {
    TestBed.configureTestingModule({
      providers: [provideRouter([]), provideHttpClient(), provideHttpClientTesting()],
    });
    const fixture = TestBed.createComponent(App);
    TestBed.inject(HttpTestingController).expectOne('/api/auth/me').flush({}, { status: 401, statusText: 'Unauthorized' });
    fixture.detectChanges();
    const root = fixture.nativeElement as HTMLElement;
    const toggle = root.querySelector<HTMLButtonElement>('.menu-toggle')!;
    toggle.click();
    fixture.detectChanges();
    expect(matchMedia).toHaveBeenCalledWith('(max-width: 47.99rem)');
    expect(root.querySelector('#site-menu')).not.toBeNull();

    media.dispatchEvent(Object.assign(new Event('change'), { matches: false }));
    fixture.detectChanges();
    expect(root.querySelector('#site-menu')).toBeNull();
    expect(toggle.getAttribute('aria-expanded')).toBe('false');

    media.dispatchEvent(Object.assign(new Event('change'), { matches: true }));
    fixture.detectChanges();
    expect(root.querySelector('#site-menu')).toBeNull();
  } finally {
    if (original) Object.defineProperty(window, 'matchMedia', original);
    else Reflect.deleteProperty(window, 'matchMedia');
  }
});

it('warns at 540 kB for the initial production bundle and errors at 1 MB', () => {
  const budgets = angularConfig.projects['findback-ai'].architect.build.configurations.production.budgets;
  expect(budgets.find(budget => budget.type === 'initial')).toEqual({
    type: 'initial', maximumWarning: '540kB', maximumError: '1MB',
  });
});
