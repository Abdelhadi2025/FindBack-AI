

import { Component, computed, input } from '@angular/core';
import type { RankedMatch } from './listing-api';
import { FrNumber } from '../ui';



export type Criterion = 'visual' | 'text' | 'geography' | 'time';
export interface EvidenceSegment {
  key: Criterion;
  label: string;
  /** Share of the full evidence scale, in percent: effective weight × completeness. */
  share: number;
  /** Criterion score returned by the API, 0–100. */
  score: number;
  /** Effective weight returned by the API, in percent. */
  weight: number;
  /** Points this criterion adds to the similarity: effective weight × score. */
  contribution: number;
}
export interface EvidenceModel {
  segments: EvidenceSegment[];
  /** Part of the scale without evidence: 100 − completeness. Null when every criterion is available. */
  missing: { share: number; labels: string[] } | null;
  similarity: number;
  completeness: number;
}

export const criterionLabels: Record<Criterion, string> = {
  visual: 'Photo', text: 'Texte', geography: 'Lieu', time: 'Date',
};
const order: Criterion[] = ['visual', 'text', 'geography', 'time'];

/**
 * Builds the evidence strip from API values only.
 * The API normalises weights over the available criteria, so weight × completeness
 * restores each criterion's share of the full scale without any client-side constant.
 */
export function evidenceModel(match: Pick<RankedMatch, 'score' | 'completeness' | 'weights' | 'visual' | 'text' | 'geography' | 'time'>): EvidenceModel {
  const scores: Record<Criterion, number | null> = { visual: match.visual, text: match.text, geography: match.geography, time: match.time };
  const segments: EvidenceSegment[] = [];
  const missingLabels: string[] = [];
  for (const key of order) {
    const score = scores[key];
    const weight = match.weights[key];
    if (score === null || !(weight > 0)) {
      missingLabels.push(criterionLabels[key]);
      continue;
    }
    segments.push({
      key, label: criterionLabels[key], score, weight: weight * 100,
      share: weight * match.completeness, contribution: weight * score,
    });
  }
  const missingShare = Math.max(0, 100 - match.completeness);
  return {
    segments,
    missing: missingShare > 0 ? { share: missingShare, labels: missingLabels } : null,
    similarity: match.score,
    completeness: match.completeness,
  };
}

@Component({
  selector: 'fb-evidence-strip',
  imports: [FrNumber],
  host: { class: 'evidence' },
  template: `
    @let data = model();
    <div class="evidence-track" aria-hidden="true" [style.grid-template-columns]="columns()">
      @for (segment of data.segments; track segment.key) {
        <span class="evidence-segment" [attr.data-criterion]="segment.key">
          <span class="evidence-fill" [style.width.%]="segment.score"></span>
        </span>
      }
      @if (data.missing) {
        <span class="evidence-segment evidence-missing"></span>
      }
    </div>
    <ul class="evidence-legend">
      @for (segment of data.segments; track segment.key) {
        <li [attr.data-criterion]="segment.key">
          <span class="evidence-swatch" aria-hidden="true"></span>
          <span class="evidence-name">{{ segment.label }}<span class="visually-hidden"> : </span></span>
          <span class="evidence-value">{{ segment.score | frNumber:0 }}<span class="muted"> / 100</span><span class="visually-hidden">, </span></span>
          <span class="evidence-weight">Part de base {{ segment.share | frNumber:1 }} %<span class="visually-hidden">, </span></span>
          <span class="evidence-weight">Poids effectif {{ segment.weight | frNumber:1 }} %</span>
        </li>
      }
      @if (data.missing; as missing) {
        <li class="evidence-missing-item">
          <span class="evidence-swatch" aria-hidden="true"></span>
          <span class="evidence-name">{{ missing.labels.join(' et ') }}<span class="visually-hidden"> : </span></span>
          <span class="evidence-value">Indisponible<span class="visually-hidden">, </span></span>
          <span class="evidence-weight">{{ missing.share | frNumber:1 }} % de l’échelle</span>
        </li>
      }
    </ul>
  `,
})
export class EvidenceStrip {
  readonly match = input.required<Parameters<typeof evidenceModel>[0]>();
  protected readonly model = computed(() => evidenceModel(this.match()));
  protected readonly columns = computed(() => {
    const { segments, missing } = this.model();
    const shares = segments.map(segment => segment.share);
    if (missing) shares.push(missing.share);
    return shares.map(share => `${share}%`).join(' ');
  });
}
