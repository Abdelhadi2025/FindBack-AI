import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { Component, DestroyRef, OnInit, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';

@Component({
  template: `
    <h1>État du service</h1>
    <p role="status">{{ message() }}</p>
    <button type="button" [disabled]="loading()" (click)="check()">Actualiser</button>
  `,
})
export class ServiceStatus implements OnInit {
  private readonly http = inject(HttpClient);
  private readonly destroyRef = inject(DestroyRef);
  protected readonly loading = signal(false);
  protected readonly message = signal('Vérification en cours…');

  ngOnInit() {
    this.check();
  }

  protected check() {
    this.loading.set(true);
    this.message.set('Vérification en cours…');
    this.http.get('/api/health').pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: () => {
        this.message.set('Le serveur répond et la base de données est connectée.');
        this.loading.set(false);
      },
      error: (error: HttpErrorResponse) => {
        this.message.set(
          error.status === 503
            ? 'Le serveur répond, mais la base de données est indisponible.'
            : 'Impossible de vérifier l’état du service.',
        );
        this.loading.set(false);
      },
    });
  }
}
