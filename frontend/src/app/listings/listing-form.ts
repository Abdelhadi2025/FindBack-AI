import { HttpEventType } from '@angular/common/http';
import { Component, DestroyRef, ElementRef, Injector, afterNextRender, computed, effect, inject, signal, viewChild } from '@angular/core';
import { rxResource, takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { filter, finalize, forkJoin, map, of, switchMap, tap } from 'rxjs';
import { AuthService } from '../auth.service';
import { ListingApi, listingError, listingPhotoUrl, photoErrorMessage, type Listing, type ListingInput, type ListingType } from './listing-api';
import { parisToday, validEventDate } from './listing-calendar';
import { ListingReauth } from './listing-reauth';
import { ListingPhotoInput, type PhotoDraft } from './listing-photo';
import { CalendarDate, ListingLoading } from './listing-ui';

@Component({
  imports: [ReactiveFormsModule, RouterLink, CalendarDate, ListingLoading, ListingReauth, ListingPhotoInput],
  template: `
    <section class="listing-page listing-editor wrap" aria-labelledby="listing-form-title">
      <a class="listing-back" routerLink="/mes-annonces">Mes annonces</a>
      <header class="listing-page-head"><div>
        <h1 id="listing-form-title">{{ id() ? 'Modifier l’annonce' : 'Publier une annonce' }}</h1>
        <p class="muted">Décrivez l’objet et indiquez la zone approximative où il a été perdu ou trouvé.</p>
      </div></header>
      @if (needsReauth() && draftAccount; as account) {
        <fb-listing-reauth [account]="account" (restored)="resume()" />
      }
      @if (restored()) { <p class="feedback" role="status">Session rétablie. Vous pouvez enregistrer vos saisies.</p> }
      @if (data.isLoading()) {
        <fb-listing-loading />
      } @else if (data.error()) {
        <div class="panel listing-feedback">
          <p role="alert">{{ message(data.error()) }}</p>
          @if (!needsReauth()) { <button type="button" class="button secondary" (click)="data.reload()">Réessayer</button> }
        </div>
      } @else if (data.value(); as loaded) {
        @if (loaded.listing?.status === 'CLOSED') {
          <p class="feedback" role="status">Une annonce clôturée ne peut plus être modifiée.</p>
        } @else {
        <form class="panel listing-form" [formGroup]="form" (ngSubmit)="save()" novalidate>
          <div class="listing-form-grid">
            <div class="field">
              <label for="listing-type">Type d’annonce</label>
              <select id="listing-type" formControlName="type">
                <option value="LOST">Objet perdu</option>
                <option value="FOUND">Objet trouvé</option>
              </select>
              @if (id()) { <p class="muted hint">Le type est fixé lors de la publication.</p> }
            </div>
            <div class="field">
              <label for="listing-category">Catégorie</label>
              <select id="listing-category" formControlName="category"
                [attr.aria-invalid]="invalid('category')" [attr.aria-describedby]="invalid('category') ? 'listing-category-error' : null">
                <option value="">Choisir une catégorie</option>
                @for (category of loaded.options.categories; track category.id) {
                  <option [value]="category.id">{{ category.label }}</option>
                }
              </select>
              @if (invalid('category')) { <p class="field-error" id="listing-category-error">Choisissez une catégorie.</p> }
            </div>
            <div class="field">
              <label for="listing-zone">Zone du campus</label>
              <select id="listing-zone" formControlName="zoneId"
                [attr.aria-invalid]="invalid('zoneId')" [attr.aria-describedby]="invalid('zoneId') ? 'listing-zone-error' : 'listing-zone-hint'">
                <option value="">Choisir une zone</option>
                @for (zone of loaded.options.zones; track zone.id) {
                  <option [value]="zone.id">{{ zone.label }}</option>
                }
              </select>
              <p class="muted hint" id="listing-zone-hint">La zone est approximative.</p>
              @if (invalid('zoneId')) { <p class="field-error" id="listing-zone-error">Choisissez une zone.</p> }
            </div>
            <div class="field">
              <label for="listing-date">Date de l’événement</label>
              <input id="listing-date" type="date" formControlName="eventDate" [attr.min]="loaded.options.minimumEventDate" [attr.max]="today()"
                [attr.aria-invalid]="invalid('eventDate')" [attr.aria-describedby]="invalid('eventDate') ? 'listing-date-error' : null">
              @if (invalid('eventDate')) { <p class="field-error" id="listing-date-error">Saisissez une date du {{ loaded.options.minimumEventDate | calendarDate }} à aujourd’hui, heure de Paris.</p> }
            </div>
          </div>
          <div class="field">
            <label for="listing-title">Titre</label>
            <input id="listing-title" formControlName="title" maxlength="120" placeholder="Ex. Trousseau de clés"
              [attr.aria-invalid]="invalid('title')" [attr.aria-describedby]="invalid('title') ? 'listing-title-error' : null">
            @if (invalid('title')) { <p class="field-error" id="listing-title-error">Saisissez un titre de 120 caractères maximum.</p> }
          </div>
          <div class="field">
            <label for="listing-description">Description publique</label>
            <textarea id="listing-description" rows="5" formControlName="description" maxlength="2000"
              [attr.aria-invalid]="invalid('description')" [attr.aria-describedby]="invalid('description') ? 'listing-description-error listing-public-hint' : 'listing-public-hint'"></textarea>
            <p class="muted hint" id="listing-public-hint">Ne publiez ni coordonnées personnelles, ni numéro de série, ni justificatif d’identité.</p>
            @if (invalid('description')) { <p class="field-error" id="listing-description-error">Saisissez une description de 2 000 caractères maximum.</p> }
          </div>
          <div class="field listing-private">
            <label for="listing-private">Détails privés <span class="muted">(facultatif)</span></label>
            <textarea id="listing-private" rows="3" formControlName="privateDetails" maxlength="500"
              aria-describedby="listing-private-hint" [attr.aria-invalid]="invalid('privateDetails')"></textarea>
            <p class="muted hint" id="listing-private-hint">Gardez ici un signe distinctif visible uniquement par vous. Maximum 500 caractères.</p>
          </div>
          @if (loaded.options.photosEnabled) {
            <p class="muted">Si l’analyse visuelle est activée, la photo sans métadonnées est envoyée à OpenAI pour
              décrire l’objet et améliorer les rapprochements. Cadrez uniquement l’objet. Évitez les visages,
              les coordonnées, les documents personnels et les réponses aux questions de propriété.</p>
          }
          <fb-listing-photo-input [existing]="existingPhoto()" [enabled]="loaded.options.photosEnabled === true"
            [busy]="saving()" [draft]="photoDraft()" (draftChange)="photoDraft.set($event)" />
          @if (uploadProgress(); as progress) {
            <div class="field">
              <label for="listing-photo-progress">Envoi de la photo · {{ progress.percent }} %</label>
              <progress id="listing-photo-progress" [value]="progress.percent" max="100"></progress>
              <p class="muted hint" role="status">{{ progress.percent === 100 ? 'Vérification et enregistrement de l’image…' : 'Envoi en cours…' }}</p>
            </div>
          }
          @if (stored() && !id() && error()) {
            <p class="feedback" role="status">Votre annonce existe. Vous pouvez réessayer la photo ou terminer sans photo.</p>
          }
          @if (error()) { <p class="feedback error" role="alert">{{ error() }}</p> }
          <div class="listing-controls">
            <button #saveButton type="submit" class="button primary" [disabled]="saving() || needsReauth()" [attr.aria-busy]="saving()">
              {{ saving() ? 'Enregistrement…' : id() ? 'Enregistrer les modifications' : stored() ? 'Terminer la publication' : 'Publier l’annonce' }}
            </button>
            <a class="button secondary" [routerLink]="(id() ?? stored()?.id) ? ['/mes-annonces', id() ?? stored()?.id] : ['/mes-annonces']">{{ stored() && !id() ? 'Voir l’annonce' : 'Annuler' }}</a>
          </div>
        </form>
        }
      }
    </section>
  `,
})
export class ListingForm {
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly api = inject(ListingApi);
  private readonly auth = inject(AuthService);
  private readonly destroyRef = inject(DestroyRef);
  private readonly injector = inject(Injector);
  private readonly saveButton = viewChild<ElementRef<HTMLButtonElement>>('saveButton');
  protected readonly draftAccount = this.auth.user();
  protected readonly needsReauth = computed(() => !!this.draftAccount && this.auth.user()?.id !== this.draftAccount.id);
  protected readonly restored = signal(false);
  protected readonly today = signal(parisToday());
  protected readonly id = toSignal(this.route.paramMap.pipe(map(params => params.get('id'))), {
    initialValue: this.route.snapshot.paramMap.get('id'),
  });
  protected readonly form = inject(FormBuilder).nonNullable.group({
    type: ['LOST' as ListingType, Validators.required],
    category: ['', Validators.required],
    zoneId: ['', Validators.required],
    eventDate: ['', [Validators.required, control => {
      const minimum = this.data?.hasValue() ? this.data.value().options.minimumEventDate : undefined;
      return minimum && !validEventDate(control.value, minimum) ? { eventDate: true } : null;
    }]],
    title: ['', [Validators.required, Validators.maxLength(120)]],
    description: ['', [Validators.required, Validators.maxLength(2000)]],
    privateDetails: ['', Validators.maxLength(500)],
  });
  protected readonly data = rxResource({
    params: () => ({ id: this.id() }),
    stream: ({ params }) => forkJoin({
      options: this.api.options,
      listing: params.id ? this.api.get(params.id, true) : of(null),
    }),
  });
  protected readonly saving = signal(false);
  protected readonly error = signal('');
  protected readonly message = listingError;
  protected readonly photoDraft = signal<PhotoDraft>(null);
  protected readonly uploadProgress = signal<{ percent: number } | null>(null);
  protected readonly stored = signal<Listing | null>(null);
  protected readonly existingPhoto = computed(() => listingPhotoUrl(this.stored() ??
    (this.data.hasValue() ? this.data.value().listing : null), true));

  constructor() {
    effect(() => {
      if (!this.data.hasValue()) return;
      const listing = this.data.value().listing;
      this.stored.set(null);
      this.photoDraft.set(null);
      if (listing) {
        const { type, category, zoneId, eventDate, title, description, privateDetails } = listing;
        this.form.reset({ type, category, zoneId, eventDate, title, description, privateDetails: privateDetails ?? '' });
        this.form.controls.type.disable();
      } else {
        this.form.controls.type.enable();
        this.form.reset();
      }
    });
  }

  protected resume() {
    this.error.set('');
    this.restored.set(true);
    if (this.data.error()) this.data.reload();
    else afterNextRender(() => this.saveButton()?.nativeElement.focus(), { injector: this.injector });
  }

  protected invalid(name: keyof typeof this.form.controls) {
    const control = this.form.controls[name];
    return control.touched && control.invalid ? 'true' : null;
  }

  protected save() {
    if (this.saving() || this.needsReauth()) return;
    this.today.set(parisToday());
    this.form.controls.eventDate.updateValueAndValidity();
    const { title, description, privateDetails } = this.form.getRawValue();
    this.form.patchValue({ title: title.trim(), description: description.trim(), privateDetails: privateDetails.trim() });
    this.error.set('');
    if (this.form.invalid) {
      this.form.markAllAsTouched();
      this.error.set('Vérifiez les champs signalés avant d’enregistrer.');
      return;
    }

    const id = this.id();
    const persisted = this.stored() ?? (this.data.hasValue() ? this.data.value().listing : null);
    const draft = this.photoDraft();
    const fields = this.form.getRawValue();
    const unchanged = persisted && Object.entries(fields).every(([key, value]) => (persisted[key as keyof ListingInput] ?? '') === value);
    const text = unchanged ? of(persisted) : this.api.save(fields, id ?? persisted?.id, this.draftAccount?.id);
    let handlingPhoto = false;
    this.saving.set(true);
    text.pipe(
      switchMap(listing => {
        this.stored.set(listing);
        handlingPhoto = !!draft;
        if (draft === 'remove') return this.api.removePhoto(listing.id, this.draftAccount?.id);
        if (!draft) return of(listing);
        this.uploadProgress.set({ percent: 0 });
        return this.api.uploadPhoto(listing.id, draft, this.draftAccount?.id).pipe(
          tap(event => {
            if (event.type === HttpEventType.UploadProgress) {
              this.uploadProgress.set({ percent: Math.min(100, Math.round(100 * event.loaded / (event.total || draft.size))) });
            }
          }),
          filter(event => event.type === HttpEventType.Response),
          map(response => response.body!.listing),
        );
      }),
      takeUntilDestroyed(this.destroyRef),
      finalize(() => {
        this.saving.set(false);
        this.uploadProgress.set(null);
      }),
    ).subscribe({
      next: listing => {
        this.api.notice.set(id ? 'Votre annonce a été modifiée.' : 'Votre annonce a été publiée.');
        void this.router.navigate(['/mes-annonces', listing.id], { replaceUrl: true });
      },
      error: error => this.error.set(handlingPhoto ? photoErrorMessage(error) : listingError(error)),
    });
  }
}
