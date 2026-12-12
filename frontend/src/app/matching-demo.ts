import { Component, computed, signal } from '@angular/core';
import { Icon } from './ui';

const examples = {
  library: {
    name: 'Boîtier blanc', location: 'Bibliothèque · Mercredi',
    result: 'Rapprochement plausible',
    reasons: 'Type d’objet cohérent · Même lieu · Date compatible',
  },
  gym: {
    name: 'Boîtier noir', location: 'Gymnase · Lundi',
    result: 'Rapprochement écarté',
    reasons: 'Lieu différent · Objet trouvé avant la date de perte',
  },
} as const;

@Component({
  selector: 'fb-matching-demo',
  imports: [Icon],
  template: `
    <figure class="match-preview" aria-labelledby="preview-title">
      <figcaption class="preview-heading">
        <span id="preview-title"><fb-icon name="scan" /> Atelier de rapprochement</span>
        <span class="preview-tag">Démonstration</span>
      </figcaption>
      <div class="preview-stage">
        <svg class="preview-orbits" viewBox="0 0 500 310" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
          <g class="preview-rings" fill="none" stroke="currentColor">
            <circle cx="250" cy="155" r="58"/><circle cx="250" cy="155" r="104"/>
            <circle cx="250" cy="155" r="150" stroke-dasharray="2 7"/>
          </g>
          <g class="preview-paths" fill="none" stroke-linecap="round">
            <path pathLength="1" d="M18 40C120 40 150 130 236 152"/>
            <path pathLength="1" d="M482 270C380 270 350 180 264 158"/>
          </g>
        </svg>
        <div class="match-item lost">
          <span class="match-object"><fb-icon name="case" /></span>
          <div><span class="item-type">Signalement de perte</span><strong>Étui d’écouteurs</strong><small>Bibliothèque · Mardi</small></div>
        </div>
        <span class="match-node" aria-hidden="true"><fb-icon name="mark" /></span>
        <div class="match-item found">
          <span class="match-object"><fb-icon name="pin" /></span>
          <div><span class="item-type">Objet trouvé</span><strong>{{ example().name }}</strong><small>{{ example().location }}</small></div>
        </div>
      </div>
      <div class="preview-controls">
        <span id="candidate-label">Comparer un objet trouvé</span>
        <div class="candidate-options" role="group" aria-labelledby="candidate-label">
          <button type="button" [attr.aria-pressed]="selected() === 'library'" (click)="selected.set('library')">Bibliothèque</button>
          <button type="button" [attr.aria-pressed]="selected() === 'gym'" (click)="selected.set('gym')">Gymnase</button>
        </div>
      </div>
      <div class="preview-result" role="status" aria-atomic="true">
        <fb-icon [name]="selected() === 'library' ? 'check' : 'scan'" />
        <div><strong>{{ example().result }}</strong><small>{{ example().reasons }}</small></div>
      </div>
      <p class="sample-note">Données fictives · Résultat illustratif</p>
    </figure>
  `,
})
export class MatchingDemo {
  protected readonly selected = signal<keyof typeof examples>('library');
  protected readonly example = computed(() => examples[this.selected()]);
}
