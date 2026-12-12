
import { Component, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import { AuthService } from './auth.service';
import { FrNumber, Icon } from './ui';
import { MatchingDemo } from './matching-demo';
import { Ambient } from './ambient';
import { ListingCatalogue } from './listings/listing-catalogue';
import { EvidenceStrip } from './listings/evidence';

/**
 * Fictional illustration only. Mirrors the documented MVP formula (SPEC §7.3–7.4)
 * so the demo strips stay internally consistent; real pages use API values.
 */
export function demoEvidence(text: number, visual: number | null, distanceKm: number, days: number) {
  const geography = 100 * Math.exp(-distanceKm / 20);
  const time = 100 * Math.exp(-days / 7);
  const visualWeight = visual === null ? 0 : 30;
  const completeness = 25 + 35 + 10 + visualWeight;
  const score = (25 * text + 35 * geography + 10 * time + visualWeight * (visual ?? 0)) / completeness;
  return {
    score, completeness, text, geography, time, visual,
    weights: { text: 25 / completeness, geography: 35 / completeness, time: 10 / completeness, visual: visualWeight / completeness },
  };
}

@Component({
  imports: [RouterLink, Icon, MatchingDemo, Ambient, ListingCatalogue, EvidenceStrip, FrNumber],
  template: `
    <div class="landing">
      <section class="hero wrap" aria-labelledby="hero-title" fbAmbient>
        <div class="hero-light" aria-hidden="true"></div>
        <div class="hero-copy">
          <p class="eyebrow"><span class="diamond" aria-hidden="true"></span> Objets perdus et trouvés · Campus SophiaTech</p>
          <h1 id="hero-title">Tout n’est pas <span>perdu.</span></h1>
          <p class="hero-lede">Un objet perdu d’un côté, un objet trouvé de l’autre. FindBack AI rapproche les annonces du campus et explique chaque suggestion, critère par critère.</p>
          <div class="hero-actions">
            <a class="button primary large" [routerLink]="auth.user() ? '/tableau-de-bord' : '/inscription'">
              {{ auth.user() ? 'Accéder à mon espace' : 'Créer mon compte' }} <fb-icon name="arrow" />
            </a>
            <a class="button secondary large" href="#catalogue">Parcourir les annonces</a>
          </div>
          <ul class="hero-facts">
            <li><fb-icon name="shield" /> Coordonnées partagées seulement avec votre accord</li>
            <li><fb-icon name="pin" /> Zones approximatives, jamais d’adresse précise</li>
            <li><fb-icon name="image" /> Photos nettoyées de leurs métadonnées</li>
          </ul>
        </div>
        <fb-matching-demo class="hero-demo" />
      </section>

      <section class="steps-section" id="fonctionnement" aria-labelledby="steps-title">
        <div class="wrap">
          <p class="section-label">Fonctionnement</p>
          <h2 id="steps-title" class="section-title">Du signalement aux retrouvailles.</h2>
          <ol class="steps">
            <li>
              <span class="diamond-badge" aria-hidden="true"><span>1</span></span>
              <h3>Publier</h3>
              <p>Décrivez l’objet, la zone approximative et la date. La photo est facultative.</p>
            </li>
            <li>
              <span class="diamond-badge" aria-hidden="true"><span>2</span></span>
              <h3>Comparer</h3>
              <p>Les annonces de type opposé sont rapprochées selon le texte, la photo, le lieu et la date. Chaque score est détaillé.</p>
            </li>
            <li>
              <span class="diamond-badge" aria-hidden="true"><span>3</span></span>
              <h3>Échanger en privé</h3>
              <p>Envoyez une demande de contact. Chacun choisit de partager ou non son adresse e-mail.</p>
            </li>
          </ol>
        </div>
      </section>

      <div id="catalogue" class="landing-catalogue"><fb-listing-catalogue [embedded]="true" /></div>

      <section class="explainer-section" aria-labelledby="explainer-title">
        <div class="wrap explainer">
          <div class="explainer-copy">
            <p class="section-label">Rapprochement explicable</p>
            <h2 id="explainer-title" class="section-title">Un score que l’on peut vérifier.</h2>
            <p class="explainer-lede">Chaque rapprochement affiche deux valeurs distinctes : la <strong>similarité</strong> entre les annonces et la <strong>complétude</strong>, c’est-à-dire la part des preuves réellement disponibles.</p>
            <dl class="criteria">
              <div data-criterion="visual"><dt><span class="evidence-swatch" aria-hidden="true"></span>Photo <span class="muted">30 %</span></dt><dd>Type, couleur, matière et forme extraits des deux photos.</dd></div>
              <div data-criterion="text"><dt><span class="evidence-swatch" aria-hidden="true"></span>Texte <span class="muted">25 %</span></dt><dd>Proximité de sens entre les titres et les descriptions.</dd></div>
              <div data-criterion="geography"><dt><span class="evidence-swatch" aria-hidden="true"></span>Lieu <span class="muted">35 %</span></dt><dd>Distance entre les zones approximatives du campus.</dd></div>
              <div data-criterion="time"><dt><span class="evidence-swatch" aria-hidden="true"></span>Date <span class="muted">10 %</span></dt><dd>Jours écoulés entre la perte et la découverte.</dd></div>
            </dl>
            <p class="muted explainer-note">Sans photo comparable, l’annonce reste éligible : la part manquante est signalée et les autres critères sont renormalisés. Une similarité n’est ni une probabilité ni une preuve de propriété.</p>
          </div>
          <figure class="panel explainer-demo" aria-labelledby="explainer-demo-title">
            <figcaption class="explainer-demo-head">
              <span id="explainer-demo-title">Lecture d’un rapprochement</span>
              <span class="preview-tag">Démonstration</span>
            </figcaption>
            @for (example of examples; track example.label) {
              <div class="explainer-example">
                <div class="explainer-example-head">
                  <strong>{{ example.label }}</strong>
                  <span class="explainer-figures tabular">
                    <span>Similarité <b>{{ example.match.score | frNumber:1 }}</b></span>
                    <span>Complétude <b>{{ example.match.completeness }} %</b></span>
                  </span>
                </div>
                <fb-evidence-strip [match]="example.match" />
              </div>
            }
            <p class="sample-note">Données fictives · La largeur indique la part de base et le remplissage indique le score du critère. Les hachures signalent une preuve indisponible. Le poids effectif sert à calculer la similarité.</p>
          </figure>
        </div>
      </section>

      <section class="cta-band wrap" aria-labelledby="cta-title">
        <div>
          <h2 id="cta-title">Vous avez perdu ou trouvé un objet ?</h2>
          <p class="muted">Publiez une annonce en quelques minutes. Les rapprochements apparaissent dans votre espace.</p>
        </div>
        <a class="button primary large" routerLink="/publier">Publier une annonce <fb-icon name="arrow" /></a>
      </section>
    </div>
  `,
})
export class Landing {
  protected readonly auth = inject(AuthService);
  protected readonly examples = [
    { label: 'Avec une photo comparable', match: demoEvidence(82, 88, 0.15, 2) },
    { label: 'Sans photo comparable', match: demoEvidence(82, null, 0.15, 2) },
  ];
}
