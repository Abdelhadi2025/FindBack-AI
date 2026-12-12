import { Component, DestroyRef, computed, effect, inject, input, linkedSignal, model, signal } from '@angular/core';
import { Icon, type IconName } from '../ui';

const retryDelaysMs = [500, 1500];
const categoryIcons: Record<string, IconName> = {
  ELECTRONICS: 'device', KEYS: 'key', BAGS: 'bag', CLOTHING: 'shirt', DOCUMENTS: 'card', OTHER: 'case',
};

@Component({
  selector: 'fb-listing-photo',
  imports: [Icon],
  host: { class: 'listing-illustration' },
  template: `
    @if (visible(); as url) {
      <img [src]="url" [alt]="alt()" [loading]="lazy() ? 'lazy' : 'eager'" decoding="async" (error)="retry(url)">
    } @else {
      <span class="listing-placeholder-mark"><fb-icon [name]="placeholderIcon()" /></span>
      <span>{{ source() ? 'Photo indisponible' : 'Sans photo' }}</span>
    }
  `,
})
export class ListingPhoto {
  readonly source = input<string | null>(null);
  readonly category = input<string | null>(null);
  protected readonly placeholderIcon = computed<IconName>(() => categoryIcons[this.category() ?? ''] ?? 'case');
  readonly alt = input('Photo de l’objet');
  readonly lazy = input(true);
  private readonly delivery = linkedSignal({ source: this.source, computation: () => ({ attempts: 0, failed: false }) });
  private timer?: ReturnType<typeof setTimeout>;
  protected readonly visible = computed(() => {
    const url = this.source();
    const { attempts, failed } = this.delivery();
    if (!url || failed) return null;
    return attempts ? `${url}${url.includes('?') ? '&' : '?'}retry=${attempts}` : url;
  });

  constructor() {
    inject(DestroyRef).onDestroy(() => clearTimeout(this.timer));
  }

  protected retry(failedUrl: string) {
    if (failedUrl !== this.visible()) return;
    clearTimeout(this.timer);
    const url = this.source();
    const { attempts } = this.delivery();
    if (!url?.startsWith('/api/listings/') || attempts >= retryDelaysMs.length) {
      this.delivery.set({ attempts, failed: true });
      return;
    }
    this.timer = setTimeout(() => {
      if (this.source() === url && this.visible() === failedUrl) this.delivery.set({ attempts: attempts + 1, failed: false });
    }, retryDelaysMs[attempts]);
  }
}

export type PhotoDraft = File | 'remove' | null;
const supported = ['image/jpeg', 'image/png', 'image/webp'];
const maxBytes = 5 * 1024 * 1024;

@Component({
  selector: 'fb-listing-photo-input',
  imports: [ListingPhoto, Icon],
  template: `
    <div class="field listing-photo-input">
      <label [attr.for]="enabled() ? 'listing-photo-file' : null">Photo <span class="muted">(facultative)</span></label>
      <p class="muted hint" id="listing-photo-hint">JPEG, PNG ou WebP, 5 Mio maximum. La photo d’une annonce active est visible par tous : cadrez uniquement l’objet.</p>
      @if (enabled()) {
        <div class="photo-drop" [class.dragging]="dragging()" (dragover)="dragOver($event)" (dragleave)="dragging.set(false)" (drop)="drop($event)">
          <span class="photo-drop-icon" aria-hidden="true"><fb-icon name="image" /></span>
          <div class="photo-drop-body">
            <input type="file" id="listing-photo-file" accept="image/jpeg,image/png,image/webp,.jpeg,.jpg,.png,.webp"
              [disabled]="busy()" [attr.aria-invalid]="error() ? 'true' : null"
              [attr.aria-describedby]="error() ? 'listing-photo-hint listing-photo-error' : 'listing-photo-hint'"
              (change)="select($event)">
            <p class="muted hint">Ou déposez une image dans ce cadre.</p>
          </div>
        </div>
      } @else {
        <p class="muted hint">L’envoi de photos est momentanément indisponible.</p>
      }
      @if (error()) { <p class="field-error" id="listing-photo-error" role="alert">{{ error() }}</p> }
      @if (draft() === 'remove') {
        <p class="muted" role="status">La photo sera retirée à l’enregistrement.</p>
      } @else if (preview() || existing()) {
        <fb-listing-photo class="listing-photo-preview" [source]="preview() ?? existing()" [lazy]="false"
          [alt]="preview() ? 'Aperçu de la photo sélectionnée' : 'Photo actuelle de l’objet'" />
      }
      @if (draft() || existing()) {
        <div><button class="button secondary" type="button" [disabled]="busy()" (click)="toggleRemoval()">
          {{ draft() === 'remove' ? 'Garder la photo actuelle' : draft() ? 'Annuler la sélection' : 'Retirer la photo' }}
        </button></div>
      }
    </div>
  `,
})
export class ListingPhotoInput {
  readonly existing = input<string | null>(null);
  readonly enabled = input(false);
  readonly busy = input(false);
  readonly draft = model<PhotoDraft>(null);
  protected readonly preview = signal<string | null>(null);
  protected readonly error = signal('');
  protected readonly dragging = signal(false);

  constructor() {
    effect(onCleanup => {
      const selected = this.draft();
      const url = selected instanceof File ? URL.createObjectURL(selected) : null;
      this.preview.set(url);
      if (url) onCleanup(() => URL.revokeObjectURL(url));
    });
  }

  protected select(event: Event) {
    const field = event.target as HTMLInputElement;
    this.choose(field.files);
    field.value = '';
  }

  protected dragOver(event: DragEvent) {
    event.preventDefault();
    if (!this.busy()) this.dragging.set(true);
  }

  protected drop(event: DragEvent) {
    event.preventDefault();
    this.dragging.set(false);
    this.choose(event.dataTransfer?.files);
  }

  protected toggleRemoval() {
    this.error.set('');
    this.draft.set(this.draft() ? null : 'remove');
  }

  private choose(files: FileList | null | undefined) {
    if (this.busy() || !this.enabled() || !files?.length) return;
    const file = files[0];
    this.error.set('');
    if (files.length > 1) this.error.set('Choisissez une seule photo.');
    else if (!file.size || file.size > maxBytes) this.error.set('Choisissez une photo non vide de 5 Mio maximum.');
    else if (file.type && !supported.includes(file.type)) this.error.set('Choisissez une image JPEG, PNG ou WebP.');
    else this.draft.set(file);
  }
}
