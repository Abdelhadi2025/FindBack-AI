import { Component } from '@angular/core';
import { RouterLink, Routes } from '@angular/router';
import { AccountPage } from './account-page';
import { AuthForm } from './auth-form';
import { requireSession } from './auth.guard';
import { ServiceStatus } from './service-status';

@Component({
  imports: [RouterLink],
  template: `
    <section class="hero">
      <h1>FindBack AI</h1>
      <p>Un espace pour retrouver les objets perdus sur votre campus.</p>
      <a class="button primary" routerLink="/tableau-de-bord">Accéder à mon espace</a>
    </section>
  `,
})
class Home {}

export const routes: Routes = [
  { path: '', component: Home },
  { path: 'etat-du-service', component: ServiceStatus },
  { path: 'inscription', component: AuthForm, data: { register: true }, title: 'Créer un compte | FindBack AI' },
  { path: 'connexion', component: AuthForm, title: 'Connexion | FindBack AI' },
  { path: 'profil', component: AccountPage, canActivate: [requireSession], data: { profile: true }, title: 'Mon profil | FindBack AI' },
  { path: 'tableau-de-bord', component: AccountPage, canActivate: [requireSession], title: 'Tableau de bord | FindBack AI' },
  { path: '**', redirectTo: '' },
];
