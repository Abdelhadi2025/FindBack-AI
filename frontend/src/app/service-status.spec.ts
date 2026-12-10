import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { ServiceStatus } from './service-status';

describe('ServiceStatus', () => {
  beforeEach(() => {
    TestBed.configureTestingModule({
      imports: [ServiceStatus],
      providers: [provideHttpClient(), provideHttpClientTesting()],
    });
  });

  afterEach(() => TestBed.inject(HttpTestingController).verify());

  it('loads the relative API URL and shows the available state', () => {
    const fixture = TestBed.createComponent(ServiceStatus);
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('[role=status]').textContent).toContain('Vérification');
    TestBed.inject(HttpTestingController)
      .expectOne({ method: 'GET', url: '/api/health' })
      .flush({ status: 'ok', database: 'connected' });
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('[role=status]').textContent).toContain('est connectée');
  });

  it('distinguishes an unavailable database from an unreachable server', () => {
    const fixture = TestBed.createComponent(ServiceStatus);
    fixture.detectChanges();
    TestBed.inject(HttpTestingController).expectOne('/api/health').flush(
      { status: 'unavailable', database: 'unavailable' },
      { status: 503, statusText: 'Service Unavailable' },
    );
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('[role=status]').textContent).toContain('indisponible');
  });

  it('distinguishes a connected database from a catalogue that is still starting', () => {
    const fixture = TestBed.createComponent(ServiceStatus);
    fixture.detectChanges();
    TestBed.inject(HttpTestingController).expectOne('/api/health').flush(
      { status: 'unavailable', database: 'connected' },
      { status: 503, statusText: 'Service Unavailable' },
    );
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('[role=status]').textContent).toContain('catalogue est temporairement indisponible');
  });
});
