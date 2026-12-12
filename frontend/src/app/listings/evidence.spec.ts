import { TestBed } from '@angular/core/testing';
import { expect, it } from 'vitest';
import { demoEvidence } from '../landing';
import { EvidenceStrip, evidenceModel } from './evidence';

// Values shaped exactly like backend/src/matching-score.ts output.
const complete = {
  score: 92.959, completeness: 100, text: 86.4, geography: 100, time: 86.69, visual: 92.3,
  weights: { text: 0.25, geography: 0.35, time: 0.1, visual: 0.3 },
};
const withoutPhoto = {
  score: 86.85714285714286, completeness: 70, text: 81, geography: 91, time: 87, visual: null,
  weights: { text: 25 / 70, geography: 0.5, time: 10 / 70, visual: 0 },
};
const sum = (values: number[]) => values.reduce((total, value) => total + value, 0);

it('derives every segment from API weights and completeness, with no client-side constant', () => {
  const model = evidenceModel(withoutPhoto);
  expect(model.segments.map(segment => segment.key)).toEqual(['text', 'geography', 'time']);
  expect(model.segments.map(segment => segment.share)).toEqual([
    withoutPhoto.weights.text * 70, withoutPhoto.weights.geography * 70, withoutPhoto.weights.time * 70,
  ]);
  expect(model.segments[0].share).toBeCloseTo(25, 10);
  expect(model.segments[1].share).toBeCloseTo(35, 10);
  expect(model.segments[0].weight).toBeCloseTo(35.714, 3);
  expect(model.missing).toEqual({ share: 30, labels: ['Photo'] });
});

it('keeps similarity and completeness separate and consistent with the strip', () => {
  for (const match of [complete, withoutPhoto]) {
    const model = evidenceModel(match);
    expect(model.similarity).toBe(match.score);
    expect(model.completeness).toBe(match.completeness);
    // Available shares cover exactly the completeness; the hatched part covers the rest.
    expect(sum(model.segments.map(segment => segment.share))).toBeCloseTo(match.completeness, 10);
    expect(sum(model.segments.map(segment => segment.share)) + (model.missing?.share ?? 0)).toBeCloseTo(100, 10);
    // Contributions (effective weight × score) add up to the similarity returned by the API.
    expect(sum(model.segments.map(segment => segment.contribution))).toBeCloseTo(match.score, 10);
  }
  expect(evidenceModel(complete).missing).toBeNull();
});

it('marks several unavailable criteria together without inventing their individual shares', () => {
  const model = evidenceModel({
    score: 80, completeness: 35, text: 80, geography: null, time: 80, visual: null,
    weights: { text: 25 / 35, geography: 0, time: 10 / 35, visual: 0 },
  });
  expect(model.missing).toEqual({ share: 65, labels: ['Photo', 'Lieu'] });
  expect(model.segments.map(segment => segment.key)).toEqual(['text', 'time']);
});

it('renders segment widths, fills and French labels from the match', () => {
  const fixture = TestBed.createComponent(EvidenceStrip);
  fixture.componentRef.setInput('match', withoutPhoto);
  fixture.detectChanges();
  const root = fixture.nativeElement as HTMLElement;
  const segments = [...root.querySelectorAll<HTMLElement>('.evidence-segment')];
  const track = root.querySelector<HTMLElement>('.evidence-track')!;
  const columns = track.style.gridTemplateColumns.split(' ');
  expect(columns.every(column => column.endsWith('%'))).toBe(true);
  expect(columns.map(parseFloat)).toEqual([25, 35, 10, 30].map(value => expect.closeTo(value, 6)));
  expect(sum(columns.map(parseFloat))).toBeCloseTo(100, 10);
  expect(segments[3].classList).toContain('evidence-missing');
  expect(root.querySelector<HTMLElement>('[data-criterion=text] .evidence-fill')?.style.width).toBe('81%');
  expect(root.querySelector('.evidence-track')?.getAttribute('aria-hidden')).toBe('true');
  const legend = root.querySelector('.evidence-legend')!.textContent!;
  expect(legend).toContain('Texte : 81 / 100, Part de base 25 %, Poids effectif 35,7 %');
  expect(legend).toContain('Photo : Indisponible, 30 % de l’échelle');
});

it('builds the clearly labelled landing demo with the documented formula', () => {
  const demo = demoEvidence(82, null, 0.15, 2);
  expect(demo.completeness).toBe(70);
  expect(demo.score).toBeCloseTo(sum([demo.text * demo.weights.text, demo.geography * demo.weights.geography, demo.time * demo.weights.time]), 10);
  expect(demoEvidence(82, 88, 0.15, 2).completeness).toBe(100);
});
