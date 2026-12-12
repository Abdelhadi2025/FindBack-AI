import { HttpClient, HttpErrorResponse, HttpParams } from '@angular/common/http';
import { Injectable, inject, signal } from '@angular/core';
import { catchError, map, shareReplay, throwError, type Observable } from 'rxjs';
import { AuthService } from '../auth.service';

export type ListingType = 'LOST' | 'FOUND';
export interface ListingInput {
  title: string;
  description: string;
  category: string;
  type: ListingType;
  zoneId: string;
  eventDate: string;
  privateDetails?: string;
}
export interface Listing extends ListingInput {
  id: string;
  status: 'ACTIVE' | 'CLOSED';
  createdAt: string;
  updatedAt: string;
  photo?: { width: number; height: number; bytes: number; version: number };
}
export interface ListingOption { id: string; label: string }
export interface ListingOptions { zones: ListingOption[]; categories: ListingOption[]; minimumEventDate: string; photosEnabled?: boolean }
export interface ListingPage { items: Listing[]; page: number; limit: number; total: number }
export interface ListingQuery { page: number; type: ListingType | ''; q: string }
export type TextAnalysisState = 'PENDING' | 'PROCESSING' | 'COMPLETED' | 'FAILED' | 'NOT_REQUESTED' | 'UNAVAILABLE' | 'CLOSED';
export type PhotoAnalysisState = TextAnalysisState | 'NO_PHOTO';
export interface AnalysisStatus<State extends string> {
  state: State;
  canRetry: boolean;
  deferredReason?: 'QUOTA';
  nextEligibleAt?: string;
}
export interface RankedMatch {
  listing: { id: string; title: string; type: ListingType; zoneLabel: string | null; eventDate: string };
  score: number;
  completeness: number;
  text: number;
  geography: number | null;
  time: number;
  visual: number | null;
  visualEvidence?: { compared: number; matched: number };
  objectScore?: number;
  weightedVisual?: true;
  rankingScore?: number;
  rankingEvidence?: 'DISTINCTIVE_DETAILS_LIMITED' | 'NO_COMPARABLE_VISUAL';
  distanceKm: number | null;
  daysElapsed: number;
  weights: { text: number; geography: number; time: number; visual: number };
}
export interface ListingMatches {
  source: { id: string; title: string; type: ListingType; objectWarning?: 'TEXT_PHOTO_CONFLICT' };
  analysis: AnalysisStatus<TextAnalysisState>;
  photoAnalysis?: AnalysisStatus<PhotoAnalysisState> & { canUpgrade?: boolean };
  matches: RankedMatch[];
}

@Injectable({ providedIn: 'root' })
export class ListingApi {
  private readonly http = inject(HttpClient);
  private readonly auth = inject(AuthService);
  private readonly base = '/api/listings';
  readonly notice = signal('');
  readonly options = this.http.get<ListingOptions>(this.base + '/options').pipe(shareReplay({
    bufferSize: 1, refCount: true,
  }));

  list(query: ListingQuery, own: boolean) {
    let params = new HttpParams().set('page', query.page);
    if (query.type) params = params.set('type', query.type);
    if (!own && query.q) params = params.set('q', query.q);
    const request = this.http.get<ListingPage>(this.base + (own ? '/mine' : ''), { params });
    return own ? this.protected(request) : request;
  }

  get(id: string, own: boolean) {
    const request = this.http.get<{ listing: Listing }>(this.base + (own ? '/mine/' : '/') + encodeURIComponent(id))
      .pipe(map(response => response.listing));
    return own ? this.protected(request) : request;
  }

  matches(id: string) {
    return this.protected(this.http.get<ListingMatches>(this.base + '/mine/' + encodeURIComponent(id) + '/matches'));
  }

  retryAnalysis(id: string) {
    return this.protected(this.http.post<{ state: 'PENDING' }>(this.base + '/mine/' + encodeURIComponent(id) + '/analysis/retry', {}));
  }

  retryPhotoAnalysis(id: string) {
    return this.protected(this.http.post<{ state: 'PENDING' }>(this.base + '/mine/' + encodeURIComponent(id) + '/photo-analysis/retry', {}));
  }

  save(input: ListingInput, id?: string, expectedAccount?: string) {
    const options = expectedAccount ? { headers: { 'X-Expected-Account': expectedAccount } } : {};
    const request = id
      ? this.http.put<{ listing: Listing }>(this.base + '/' + encodeURIComponent(id), input, options)
      : this.http.post<{ listing: Listing }>(this.base, input, options);
    return this.protected(request.pipe(map(response => response.listing)));
  }

  close(id: string) {
    return this.protected(this.http.post<{ listing: Listing }>(this.base + '/' + encodeURIComponent(id) + '/close', {})
      .pipe(map(response => response.listing)));
  }

  uploadPhoto(id: string, file: File, expectedAccount?: string) {
    const headers: Record<string, string> = { 'Content-Type': 'application/octet-stream' };
    if (expectedAccount) headers['X-Expected-Account'] = expectedAccount;
    return this.protected(this.http.put<{ listing: Listing }>(listingPhotoPath(id), file, {
      headers, observe: 'events', reportProgress: true,
    }));
  }

  removePhoto(id: string, expectedAccount?: string) {
    const options = expectedAccount ? { headers: { 'X-Expected-Account': expectedAccount } } : {};
    return this.protected(this.http.delete<{ listing: Listing }>(listingPhotoPath(id), options)
      .pipe(map(response => response.listing)));
  }

  remove(id: string) {
    return this.protected(this.http.delete<void>(this.base + '/' + encodeURIComponent(id)));
  }

  takeNotice() {
    const message = this.notice();
    this.notice.set('');
    return message;
  }

  private protected<T>(request: Observable<T>) {
    return request.pipe(catchError((error: HttpErrorResponse) => {
      if (error.status === 401) this.auth.expireSession();
      return throwError(() => error);
    }));
  }
}

function listingPhotoPath(id: string, own = false) {
  return '/api/listings/' + (own ? 'mine/' : '') + encodeURIComponent(id) + '/photo';
}

export function listingPhotoUrl(listing: Listing | null | undefined, own = false) {
  return listing?.photo ? listingPhotoPath(listing.id, own) + '?v=' + listing.photo.version : null;
}

export function listingLabel(options: ListingOption[], id: string) {
  return options.find(option => option.id === id)?.label ?? 'Non renseigné';
}

export function photoErrorMessage(error: unknown) {
  if (!(error instanceof HttpErrorResponse)) return 'La photo n’a pas été enregistrée. Réessayez.';
  switch (error.error?.code) {
    case 'PHOTO_FORMAT': return 'Choisissez une image JPEG, PNG ou WebP.';
    case 'PHOTO_DIMENSIONS': return 'Choisissez une photo de 6 000 pixels maximum par côté et de 20 mégapixels maximum.';
    case 'PHOTO_BIT_DEPTH': return 'Choisissez une image avec une profondeur de couleur de 8 bits par canal.';
    case 'PHOTO_MEMORY': return 'La photo est trop grande après décodage. Réduisez ses dimensions et réessayez.';
    case 'PHOTO_BUSY': return 'Une photo est déjà en cours de traitement. Réessayez dans un instant.';
    case 'PHOTO_INVALID': return 'La photo est illisible ou animée. Choisissez une image fixe.';
    case 'PHOTO_CHANGED': return 'La photo a changé pendant l’envoi. Vous pouvez réessayer ou consulter l’annonce.';
    case 'PHOTO_STORAGE_UNAVAILABLE': return 'Le stockage des photos est momentanément indisponible. Réessayez.';
    case 'PHOTO_SIZE': return 'La photo ne doit pas dépasser 5 Mio.';
  }
  if (error.status === 413) return 'La photo ne doit pas dépasser 5 Mio.';
  if (error.status === 429 && !error.error?.code) return 'Trop de tentatives d’envoi. Réessayez dans un instant.';
  if ([401, 403, 404, 409, 429].includes(error.status)) return listingError(error);
  return 'La photo n’a pas été enregistrée. Réessayez.';
}

export function listingError(error: unknown) {
  const status = error instanceof HttpErrorResponse ? error.status : 0;
  if (error instanceof HttpErrorResponse) {
    switch (error.error?.code) {
      case 'LISTING_ACTIVE_LIMIT': return 'Vous avez atteint le nombre maximal d’annonces actives. Clôturez une annonce pour en publier une autre.';
      case 'LISTING_WRITE_LIMIT': return 'Vous avez atteint la limite de modifications. Réessayez plus tard.';
      case 'LISTING_CLOSED': return 'Une annonce clôturée ne peut plus être modifiée.';
      case 'LISTING_TYPE_IMMUTABLE': return 'Le type de l’annonce ne peut plus être modifié après publication.';
      case 'SESSION_ACCOUNT_CHANGED': return 'Reconnectez-vous au compte qui a commencé ce formulaire.';
      case 'EMAIL_VERIFICATION_REQUIRED': return 'Vérifiez votre adresse e-mail depuis votre profil avant de publier.';
    }
  }
  switch (status) {
    case 400: return 'Vérifiez les informations saisies.';
    case 401: return 'Votre session a pris fin. Reconnectez-vous pour continuer.';
    case 403: return 'Cette action n’est pas autorisée depuis cette adresse.';
    case 404: return 'Cette annonce est introuvable ou n’est plus disponible.';
    case 429: return 'Trop de consultations depuis votre réseau. Réessayez dans un instant.';
    default: return 'Le service des annonces est indisponible. Réessayez dans un instant.';
  }
}
