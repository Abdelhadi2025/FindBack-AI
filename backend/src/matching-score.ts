import type { ListingType } from './listing-options.js';
import { compareVisual, type VisualAttributes } from './visual-analysis.js';

export interface MatchInput {
  id: string;
  owner: string;
  type: ListingType;
  status: 'ACTIVE' | 'CLOSED';
  eventDate: string;
  location?: { latitude: number; longitude: number };
  vector: readonly number[];
  visualAttributes?: VisualAttributes;
}

export interface MatchScore {
  score: number;
  completeness: number;
  text: number;
  geography: number | null;
  time: number;
  visual: number | null;
  visualEvidence?: { compared: number; matched: number };
  distanceKm: number | null;
  daysElapsed: number;
  weights: { text: number; geography: number; time: number; visual: number };
}

export function cosineSimilarity(left: readonly number[], right: readonly number[]) {
  if (!left.length || left.length !== right.length) return null;
  let product = 0;
  let leftSquare = 0;
  let rightSquare = 0;
  for (let index = 0; index < left.length; index++) {
    product += left[index] * right[index];
    leftSquare += left[index] ** 2;
    rightSquare += right[index] ** 2;
  }
  const cosine = product / Math.sqrt(leftSquare * rightSquare);
  return Number.isFinite(cosine) ? Math.min(1, Math.max(-1, cosine)) : null;
}

function day(value: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return NaN;
  const date = new Date(value + 'T00:00:00Z');
  return Number.isFinite(date.getTime()) && date.toISOString().startsWith(value) ? date.getTime() / 86_400_000 : NaN;
}

function distance(left: NonNullable<MatchInput['location']>, right: NonNullable<MatchInput['location']>) {
  const radians = (value: number) => value * Math.PI / 180;
  const haversine = Math.sin(radians(right.latitude - left.latitude) / 2) ** 2 +
    Math.cos(radians(left.latitude)) * Math.cos(radians(right.latitude)) *
    Math.sin(radians(right.longitude - left.longitude) / 2) ** 2;
  return 2 * 6371 * Math.asin(Math.sqrt(Math.min(1, Math.max(0, haversine))));
}

export function scoreMatch(source: MatchInput, candidate: MatchInput, minima: { textMinimum: number; overallMinimum: number }): MatchScore | null {
  if (source.status !== 'ACTIVE' || candidate.status !== 'ACTIVE' || source.id === candidate.id ||
      source.type === candidate.type || source.owner === candidate.owner) return null;
  const daysElapsed = source.type === 'LOST' ? day(candidate.eventDate) - day(source.eventDate) :
    day(source.eventDate) - day(candidate.eventDate);
  if (!Number.isFinite(daysElapsed) || daysElapsed < 0) return null;
  const cosine = cosineSimilarity(source.vector, candidate.vector);
  if (cosine === null) return null;
  const text = 100 * Math.max(0, cosine);
  if (text < minima.textMinimum) return null;
  const distanceKm = source.location && candidate.location ? distance(source.location, candidate.location) : null;
  const geography = distanceKm === null ? null : 100 * Math.exp(-distanceKm / 20);
  const time = 100 * Math.exp(-daysElapsed / 7);
  const geographyWeight = geography === null ? 0 : 35;
  const picture = compareVisual(source.visualAttributes, candidate.visualAttributes);
  const visual = picture?.score ?? null;
  const visualWeight = visual === null ? 0 : 30;
  const completeness = 25 + geographyWeight + 10 + visualWeight;
  const score = Math.min(100, (25 * text + geographyWeight * (geography ?? 0) + 10 * time + visualWeight * (visual ?? 0)) / completeness);
  if (score < minima.overallMinimum) return null;
  return {
    score, completeness, text, geography, time, visual, distanceKm, daysElapsed,
    ...(picture && { visualEvidence: { compared: picture.compared, matched: picture.matched } }),
    weights: { text: 25 / completeness, geography: geographyWeight / completeness, time: 10 / completeness, visual: visualWeight / completeness },
  };
}

export function rankMatches<T extends MatchInput>(source: MatchInput, candidates: T[], minima: { textMinimum: number; overallMinimum: number }) {
  return candidates.flatMap(candidate => {
    const evidence = scoreMatch(source, candidate, minima);
    return evidence ? [{ candidate, ...evidence }] : [];
  }).sort((left, right) => right.score - left.score || right.completeness - left.completeness ||
    (left.candidate.id < right.candidate.id ? -1 : Number(left.candidate.id > right.candidate.id))).slice(0, 5);
}
