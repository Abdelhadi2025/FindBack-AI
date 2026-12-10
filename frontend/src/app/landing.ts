import { Component, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import { AuthService } from './auth.service';
import { Brand, Icon } from './ui';
import { MatchingDemo } from './matching-demo';
import { Ambient } from './ambient';
import { ListingCatalogue } from './listings/listing-catalogue';

@Component({
  imports: [RouterLink, Brand, Icon, MatchingDemo, Ambient, ListingCatalogue],
  template: `
    <div class="landing">
      <section class="hero wrap" aria-labelledby="hero-title" fbAmbient>
        <div class="hero-light" aria-hidden="true"></div>
        <div class="hero-copy">
          <p class="eyebrow"><span class="signal-dot"></span> Objets perdus sur le campus</p>
          <h1 id="hero-title">Tout n’est pas <span>perdu.</span></h1>
          <p class="hero-lede">Un objet perdu d’un côté, trouvé de l’autre. Consultez les signalements du campus SophiaTech ou publiez le vôtre.</p>
          <div class="hero-actions">
            <a class="button primary" [routerLink]="auth.user() ? '/tableau-de-bord' : '/inscription'">
              {{ auth.user() ? 'Accéder à mon espace' : 'Créer mon compte' }} <fb-icon name="arrow" />
            </a>
            <a class="button secondary" href="#catalogue">Consulter les annonces</a>
          </div>
        </div>
        <fb-matching-demo class="hero-demo" />
      </section>

      <div id="catalogue" class="landing-catalogue"><fb-listing-catalogue [embedded]="true" /></div>

      <section class="how-section" id="fonctionnement" aria-labelledby="how-title">
        <div class="wrap story-layout">
          <div class="section-heading">
            <h2 id="how-title">Du signalement aux retrouvailles.</h2>
            <p class="muted">Publiez un signalement dès aujourd’hui. Le rapprochement et la prise de contact viendront ensuite.</p>
          </div>
          <div class="feature-grid">
            <article class="feature panel"><span class="icon-tile"><fb-icon name="pin" /></span>
              <h3>Décrire l’objet</h3><p>Un signalement rassemble la description, le lieu approximatif et la date de perte ou de découverte.</p>
            </article>
            <article class="feature panel"><span class="icon-tile"><fb-icon name="scan" /></span>
              <h3>Examiner les correspondances</h3><p>Les signalements compatibles pourront être rapprochés, avec des critères visibles pour comprendre chaque suggestion.</p>
            </article>
            <article class="feature panel"><span class="icon-tile"><fb-icon name="lock" /></span>
              <h3>Échanger en privé</h3><p>La prise de contact se fera par demande privée. Chacun choisira les coordonnées qu’il souhaite partager.</p>
            </article>
          </div>
        </div>
      </section>

      <footer class="landing-footer wrap">
        <fb-brand />
        <nav aria-label="Pied de page">
          <a href="#fonctionnement">Fonctionnement</a>
          <a routerLink="/etat-du-service">État du service</a>
        </nav>
      </footer>
    </div>
  `,
})
export class Landing {
  protected readonly auth = inject(AuthService);
}
