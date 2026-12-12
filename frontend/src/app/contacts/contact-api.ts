import { HttpClient, HttpErrorResponse, HttpParams } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { catchError, throwError, type Observable } from 'rxjs';
import { AuthService } from '../auth.service';

export type Direction = 'incoming' | 'outgoing';
export type Decision = 'accept' | 'reject' | 'cancel';
export const statusLabels = { PENDING: 'En attente', ACCEPTED: 'Acceptée', REJECTED: 'Refusée', CANCELLED: 'Annulée' };
export const statusTones = { PENDING: 'progress', ACCEPTED: 'success', REJECTED: 'danger', CANCELLED: 'neutral' } as const;
export interface ContactSummary {
  id: string;
  direction: Direction;
  sourceTitle: string | null;
  targetTitle: string | null;
  status: keyof typeof statusLabels;
  cancellation?: 'SENDER' | 'LISTING_UNAVAILABLE';
  createdAt: string;
}
export interface ContactDetail extends ContactSummary {
  message: string;
  evidence?: string;
  sharedEmail?: string;
  sharingOwnEmail: boolean;
  listingsUnavailable: boolean;
}
export interface ContactSource { id: string; title: string }

@Injectable({ providedIn: 'root' })
export class ContactApi {
  private readonly http = inject(HttpClient);
  private readonly auth = inject(AuthService);
  private readonly base = '/api/contact-requests';

  list(direction: Direction, before?: string) {
    let params = new HttpParams().set('direction', direction);
    if (before) params = params.set('before', before);
    return this.session(this.http.get<{ requests: ContactSummary[]; next: string | null }>(this.base, { params }));
  }
  get(id: string) {
    return this.session(this.http.get<ContactDetail>(this.base + '/' + encodeURIComponent(id)));
  }
  sources(target: string) {
    return this.session(this.http.get<{ sources: ContactSource[] }>(this.base + '/sources/' + encodeURIComponent(target)));
  }
  send(input: { sourceListing: string; targetListing: string; accountId: string; message: string; evidence: string; shareEmail?: string }) {
    return this.session(this.http.post<{ id: string }>(this.base, input));
  }
  decide(id: string, action: Decision, accountId: string, shareEmail?: string) {
    return this.session(this.http.post(this.base + '/' + encodeURIComponent(id) + '/' + action, { accountId, shareEmail }));
  }
  private session<T>(request: Observable<T>) {
    return request.pipe(catchError((error: HttpErrorResponse) => {
      if (error.status === 401) this.auth.expireSession();
      return throwError(() => error);
    }));
  }
}

export function contactError(error: unknown) {
  if (error instanceof HttpErrorResponse) {
    switch (error.error?.code) {
      case 'EMAIL_VERIFICATION_REQUIRED': return 'Vérifiez votre adresse e-mail depuis votre profil pour continuer.';
      case 'CONTACT_INCOMPATIBLE': return 'Ces annonces ne permettent pas cette demande. Vérifiez leur type, leur date et leur état.';
      case 'CONTACT_PENDING': return 'Une demande est déjà en attente pour ces annonces.';
      case 'CONTACT_DECIDED': return 'Cette demande a déjà été traitée. Actualisez son état.';
      case 'CONTACT_COOLDOWN': return 'Attendez 24 heures après le refus ou l’annulation avant de renvoyer une demande pour ces annonces.';
      case 'CONTACT_PENDING_LIMIT': return 'Vous avez trop de demandes en attente. Vous pouvez en annuler depuis les demandes envoyées.';
      case 'CONTACT_ACCOUNT_CHANGED': return 'Le compte ou l’adresse a changé. Rouvrez le formulaire.';
      case 'CONTACT_MESSAGE_EMAIL': return 'Retirez les adresses e-mail du message et des indices. Utilisez la case de consentement pour partager la vôtre.';
      case 'CONTACT_INVALID': return 'Vérifiez les champs de la demande.';
    }
    if (error.status === 401) return 'Reconnectez-vous pour continuer.';
    if (error.status === 404) return 'Cette demande est indisponible.';
    if (error.status === 429) return 'Limite de demandes atteinte. Réessayez plus tard.';
  }
  return 'Les demandes sont momentanément indisponibles. Réessayez.';
}
