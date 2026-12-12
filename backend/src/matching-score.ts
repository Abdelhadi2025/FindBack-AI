import type { ListingType } from './listing-options.js';
import { incompatibleObjects, type ObjectAssessment } from './object-taxonomy.js';
import { compareVisual, type VisualAttributes, type VisualWeights } from './visual-analysis.js';

export interface MatchInput {
  id: string;
  owner: string;
  type: ListingType;
  status: 'ACTIVE' | 'CLOSED';
  eventDate: string;
  location?: { latitude: number; longitude: number };
  vector: readonly number[];
  visualAttributes?: VisualAttributes;
  object?: ObjectAssessment;
}

export interface MatchScore {
  score: number;
  completeness: number;
  text: number;
  geography: number | null;
  time: number;
  visual: number | null;
  visualEvidence?: { compared: number; matched: number };
  objectScore?: number;
  weightedVisual?: true;
  rankingScore?: number;
  rankingEvidence?: 'DISTINCTIVE_DETAILS_LIMITED' | 'NO_COMPARABLE_VISUAL';
  distanceKm: number | null;
  daysElapsed: number;
  weights: { text: number; geography: number; time: number; visual: number };
}

export interface MatchingPolicy {
  categoryGate: boolean;
  objectMinimum: number;
  visualWeights?: VisualWeights;
  partialSets?: boolean;
  detailDiscount?: number;
}

export const diagnosticVisualWeights = { category: 1, shape: 1, material: 2, brand: 3, colors: 1, patterns: 1, features: 3 };
export const multimodalPolicy: MatchingPolicy = { categoryGate: true, objectMinimum: 58, visualWeights: diagnosticVisualWeights };
export const detailRankingPolicy: MatchingPolicy = { ...multimodalPolicy, detailDiscount: 0.5 };

const distinctiveFeatures = new Set(['scratched', 'dented', 'cracked', 'patch', 'sticker', 'reflector']);

function visualDetailSupport(left: VisualAttributes, right: VisualAttributes) {
  if (left.features?.some(feature => distinctiveFeatures.has(feature) && right.features?.includes(feature))) return 1;
  const equalMaterial = left.material !== null && left.material === right.material;
  const equalBrand = left.brand !== null && left.brand === right.brand;
  return (Number(equalMaterial) + Number(equalBrand)) / 2;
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

export function scoreMatch(source: MatchInput, candidate: MatchInput, minima: { textMinimum: number; overallMinimum: number },
  policy?: MatchingPolicy): MatchScore | null {
  if (source.status !== 'ACTIVE' || candidate.status !== 'ACTIVE' || source.id === candidate.id ||
      source.type === candidate.type || source.owner === candidate.owner) return null;
  const daysElapsed = source.type === 'LOST' ? day(candidate.eventDate) - day(source.eventDate) :
    day(source.eventDate) - day(candidate.eventDate);
  if (!Number.isFinite(daysElapsed) || daysElapsed < 0) return null;
  if (policy?.categoryGate && incompatibleObjects(source.object, candidate.object)) return null;
  const cosine = cosineSimilarity(source.vector, candidate.vector);
  if (cosine === null) return null;
  const text = 100 * Math.max(0, cosine);
  if (text < minima.textMinimum) return null;
  const picture = compareVisual(source.visualAttributes, candidate.visualAttributes, policy?.visualWeights, policy?.partialSets);
  const visual = picture?.score ?? null;
  const visualWeight = visual === null ? 0 : 30;
  const objectPoints = 25 * text + visualWeight * (visual ?? 0);
  const objectScore = objectPoints / (25 + visualWeight);
  if (policy && objectScore < policy.objectMinimum) return null;
  const distanceKm = source.location && candidate.location ? distance(source.location, candidate.location) : null;
  const geography = distanceKm === null ? null : 100 * Math.exp(-distanceKm / 20);
  const time = 100 * Math.exp(-daysElapsed / 7);
  const geographyWeight = geography === null ? 0 : 35;
  const completeness = 25 + geographyWeight + 10 + visualWeight;
  const score = Math.min(100, (25 * text + geographyWeight * (geography ?? 0) + 10 * time + visualWeight * (visual ?? 0)) / completeness);
  if (score < minima.overallMinimum) return null;
  return {
    score, completeness, text, geography, time, visual, distanceKm, daysElapsed,
    ...(picture && { visualEvidence: { compared: picture.compared, matched: picture.matched } }),
    ...(policy && { objectScore }),
    ...(visual !== null && policy?.visualWeights && { weightedVisual: true as const }),
    weights: { text: 25 / completeness, geography: geographyWeight / completeness, time: 10 / completeness, visual: visualWeight / completeness },
  };
}

export function rankMatches<T extends MatchInput>(source: MatchInput, candidates: T[],
  minima: { textMinimum: number; overallMinimum: number }, policy?: MatchingPolicy) {
  const ranked = candidates.flatMap(candidate => {
    const evidence = scoreMatch(source, candidate, minima, policy);
    return evidence ? [{ candidate, ...evidence }] : [];
  }).sort((left, right) => right.score - left.score || right.completeness - left.completeness ||
    (left.candidate.id < right.candidate.id ? -1 : Number(left.candidate.id > right.candidate.id))).slice(0, 5);
  const discount = policy?.detailDiscount;
  if (discount === undefined) return ranked;

  // Keep the baseline result set intact. Inconclusive visual evidence can change order, never eligibility.
  return ranked.map(match => {
    const { candidate, visual, score, weights } = match;
    if (visual === null || !source.visualAttributes || !candidate.visualAttributes) {
      return { ...match, rankingScore: score, rankingEvidence: 'NO_COMPARABLE_VISUAL' as const };
    }
    const support = visualDetailSupport(source.visualAttributes, candidate.visualAttributes);
    const reduction = discount * (1 - support) * Math.max(visual - 50, 0) * weights.visual;
    return { ...match, rankingScore: score - reduction,
      ...(support < 1 && { rankingEvidence: 'DISTINCTIVE_DETAILS_LIMITED' as const }) };
  }).sort((left, right) => right.rankingScore - left.rankingScore);
}
