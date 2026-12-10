import { Component } from '@angular/core';
import { Routes } from '@angular/router';
import { ServiceStatus } from './service-status';

@Component({
  template: '<h1>FindBack AI</h1><p>Le socle de l’application est en place.</p>',
})
class Home {}

export const routes: Routes = [
  { path: '', component: Home },
  { path: 'etat-du-service', component: ServiceStatus },
  { path: '**', redirectTo: '' },
];
