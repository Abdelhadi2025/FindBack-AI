import { Routes } from '@angular/router';
import { AccountPage } from './account-page';
import { AuthForm } from './auth-form';
import { requireSession } from './auth.guard';
import { Landing } from './landing';
import { ServiceStatus } from './service-status';

export const routes: Routes = [
  { path: '', component: Landing, title: 'FindBack AI' },
  { path: 'etat-du-service', component: ServiceStatus, title: 'État du service | FindBack AI' },
  { path: 'inscription', component: AuthForm, data: { register: true }, title: 'Créer un compte | FindBack AI' },
  { path: 'connexion', component: AuthForm, title: 'Connexion | FindBack AI' },
  { path: 'profil', component: AccountPage, canActivate: [requireSession], data: { profile: true }, title: 'Mon profil | FindBack AI' },
  { path: 'tableau-de-bord', component: AccountPage, canActivate: [requireSession], title: 'Tableau de bord | FindBack AI' },
  { path: '**', redirectTo: '' },
];
