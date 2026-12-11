import { scoreMatch, rankMatches } from '../dist/matching-score.js';

export const baseline = { textMinimum: 50, overallMinimum: 60, geographyWeight: 35, categoryPenalty: 0 };

export function evaluate(cases, settings) {
  let tp = 0, fp = 0, fn = 0, topOne = 0, reciprocalRank = 0, positiveQueries = 0;
  const rows = cases.map(({ id, source, candidates }) => {
    const pairs = candidates.map(candidate => {
      const evidence = scoreMatch(source, candidate, { textMinimum: 0, overallMinimum: 0 });
      if (!evidence) return { candidate, eligible: false };
      const { score: baselineScore, text, geography, time, completeness, distanceKm, daysElapsed } = evidence;
      const weight = geography === null ? 0 : settings.geographyWeight;
      const incompatible = source.category && candidate.category && source.category !== candidate.category &&
        source.category !== 'OTHER' && candidate.category !== 'OTHER';
      const score = (25 * text + weight * (geography ?? 0) + 10 * time) / (35 + weight) -
        (incompatible ? settings.categoryPenalty : 0);
      return { candidate, eligible: true, score, baselineScore, text, geography, time, completeness, distanceKm,
        daysElapsed, incompatible: Boolean(incompatible) };
    });
    const ranked = settings === baseline ? rankMatches(source, candidates, baseline).map(match => match.candidate.id) :
      pairs.filter(pair => pair.eligible && pair.text >= settings.textMinimum && pair.score >= settings.overallMinimum)
        .sort((left, right) => right.score - left.score || right.completeness - left.completeness ||
          (left.candidate.id < right.candidate.id ? -1 : Number(left.candidate.id > right.candidate.id)))
        .slice(0, 5).map(pair => pair.candidate.id);
    const position = ranked.findIndex(id => candidates.find(candidate => candidate.id === id).expected) + 1;
    if (candidates.some(candidate => candidate.expected)) {
      positiveQueries++;
      topOne += Number(position === 1);
      reciprocalRank += position ? 1 / position : 0;
    }
    return { id, ranking: ranked, pairs: pairs.map(({ candidate, ...pair }) => {
      const returned = ranked.includes(candidate.id);
      if (candidate.expected && returned) tp++;
      if (!candidate.expected && returned) fp++;
      if (candidate.expected && !returned) fn++;
      return { id: candidate.id, expected: candidate.expected, scenario: candidate.scenario, returned, ...pair };
    }) };
  });
  return { settings, tp, fp, fn, positiveQueries, precision: tp + fp ? tp / (tp + fp) : null,
    recall: tp + fn ? tp / (tp + fn) : null, f1: 2 * tp + fp + fn ? 2 * tp / (2 * tp + fp + fn) : null,
    top1: positiveQueries ? topOne / positiveQueries : null, mrr: positiveQueries ? reciprocalRank / positiveQueries : null, rows };
}

export function selectSettings(validation, overrides = {}) {
  const trials = [50, 55, 60, 65, 70, 75, 80].flatMap(textMinimum =>
    [60, 65, 70, 75, 80, 85, 90].map(overallMinimum =>
      evaluate(validation, { ...baseline, textMinimum, overallMinimum, ...overrides })));
  return trials.sort((a, b) => b.f1 - a.f1 || b.mrr - a.mrr || b.recall - a.recall ||
    a.settings.textMinimum - b.settings.textMinimum || a.settings.overallMinimum - b.settings.overallMinimum)[0].settings;
}
