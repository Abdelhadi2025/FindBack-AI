import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { Component, DestroyRef, OnInit, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { Icon } from './ui';

@Component({
  imports: [Icon],
  template: `
    <section class="status-page wrap" aria-labelledby="status-title">
      <h1 id="status-title">État du service</h1>
      <p class="muted">Disponibilité de FindBack AI et de sa base de données.</p>
      <div class="panel status-panel">
        <span class="icon-tile" [class.success-tile]="healthy()"><fb-icon name="activity" /></span>
        <p role="status">{{ message() }}</p>
        <button class="button secondary" type="button" [disabled]="loading()" (click)="check()">
          <fb-icon name="refresh" /> {{ loading() ? 'Vérification…' : 'Actualiser' }}
        </button>
      </div>
    </section>
  `,
})
export class ServiceStatus implements OnInit {
  private readonly http = inject(HttpClient);
  private readonly destroyRef = inject(DestroyRef);
  protected readonly loading = signal(false);
  protected readonly healthy = signal(false);
  protected readonly message = signal('Vérification en cours…');

  ngOnInit() {
    this.check();
  }

  protected check() {
    this.loading.set(true);
    this.healthy.set(false);
    this.message.set('Vérification en cours…');
    this.http.get('/api/health').pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: () => {
        this.healthy.set(true);
        this.message.set('Le serveur répond et la base de données est connectée.');
        this.loading.set(false);
      },
      error: (error: HttpErrorResponse) => {
        if (error.status === 503) {
          this.message.set(error.error?.database === 'connected'
            ? 'La base de données est connectée, mais le catalogue est temporairement indisponible.'
            : 'Le serveur répond, mais la base de données est indisponible.');
        } else {
          this.message.set('Impossible de vérifier l’état du service.');
        }
        this.loading.set(false);
      },
    });
  }
}
