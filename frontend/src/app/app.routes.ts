import { Routes } from '@angular/router';
import { AccountPage } from './account-page';
import { AccountEmailPage } from './account-email-page';
import { AuthForm } from './auth-form';
import { requireSession } from './auth.guard';
import { Landing } from './landing';
import { ServiceStatus } from './service-status';
import { ListingCatalogue } from './listings/listing-catalogue';
import { ListingDetail } from './listings/listing-detail';
import { ListingForm } from './listings/listing-form';

export const routes: Routes = [
  { path: '', component: Landing, title: 'FindBack AI' },
  { path: 'etat-du-service', component: ServiceStatus, title: 'État du service | FindBack AI' },
  { path: 'inscription', component: AuthForm, data: { register: true }, title: 'Créer un compte | FindBack AI' },
  { path: 'connexion', component: AuthForm, title: 'Connexion | FindBack AI' },
  { path: 'mot-de-passe-oublie', component: AccountEmailPage, data: { mode: 'forgot' }, title: 'Mot de passe oublié | FindBack AI' },
  { path: 'reinitialiser-mot-de-passe', component: AccountEmailPage, data: { mode: 'reset' }, title: 'Réinitialiser le mot de passe | FindBack AI' },
  { path: 'verifier-email', component: AccountEmailPage, data: { mode: 'verify' }, title: 'Vérifier mon adresse e-mail | FindBack AI' },
  { path: 'profil', component: AccountPage, canActivate: [requireSession], data: { profile: true }, title: 'Mon profil | FindBack AI' },
  { path: 'tableau-de-bord', component: AccountPage, canActivate: [requireSession], title: 'Tableau de bord | FindBack AI' },
  { path: 'demandes-de-contact', loadComponent: () => import('./contacts/contact-requests-page').then(module => module.ContactRequestsPage),
    canActivate: [requireSession], title: 'Demandes de contact | FindBack AI' },
  { path: 'annonces', component: ListingCatalogue, title: 'Annonces | FindBack AI' },
  { path: 'annonces/:id', component: ListingDetail, title: 'Annonce | FindBack AI' },
  { path: 'publier', component: ListingForm, canActivate: [requireSession], title: 'Publier | FindBack AI' },
  { path: 'mes-annonces', component: ListingCatalogue, canActivate: [requireSession], data: { own: true }, title: 'Mes annonces | FindBack AI' },
  { path: 'mes-annonces/:id/modifier', component: ListingForm, canActivate: [requireSession], title: 'Modifier l’annonce | FindBack AI' },
  { path: 'mes-annonces/:id/rapprochements', loadComponent: () => import('./listings/listing-matches').then(module => module.ListingMatchesPage),
    canActivate: [requireSession], title: 'Rapprochements | FindBack AI' },
  { path: 'mes-annonces/:id', component: ListingDetail, canActivate: [requireSession], data: { own: true }, title: 'Mon annonce | FindBack AI' },
  { path: '**', redirectTo: '' },
];
