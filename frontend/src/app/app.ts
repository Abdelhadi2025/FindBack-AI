import { Component } from '@angular/core';
import { RouterLink, RouterOutlet } from '@angular/router';

@Component({
  imports: [RouterLink, RouterOutlet],
  selector: 'app-root',
  template: `
    <header>
      <a routerLink="/">FindBack AI</a>
      <a routerLink="/etat-du-service">État du service</a>
    </header>
    <main>
      <router-outlet />
    </main>
  `,
})
export class App {}
