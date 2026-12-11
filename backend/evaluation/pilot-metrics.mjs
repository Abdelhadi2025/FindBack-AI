import { rankMatches, scoreMatch } from '../dist/matching-score.js';

export const baseline = Object.freeze({ scaleKm: 20, geographyWeight: 35, textMinimum: 50, overallMinimum: 60 });
export const grid = {
  scaleKm: [20, 2, 0.5],
  geographyWeight: [35, 25, 15],
  textMinimum: [50, 60, 65, 70],
  overallMinimum: [60, 70, 80],
};
export const configurations = grid.scaleKm.flatMap(scaleKm =>
  grid.geographyWeight.flatMap(geographyWeight => grid.textMinimum.flatMap(textMinimum =>
    grid.overallMinimum.map(overallMinimum => ({ scaleKm, geographyWeight, textMinimum, overallMinimum })))));
export const bootstrapReplicates = 5000;
const metricNames = ['precision', 'recall', 'f1', 'top1', 'mrr'];
const noMinimum = { textMinimum: 0, overallMinimum: 0 };

export function prepare(cases) {
  return cases.map(({ id, source, candidates }) => ({
    id, source, candidates, pairs: candidates.map(candidate => ({ candidate, evidence: scoreMatch(source, candidate, noMinimum) })),
  }));
}

export function evaluate(cases, settings) {
  const rows = cases.map(({ id, source, candidates, pairs }) => {
    const scored = pairs.map(({ candidate, evidence }) => {
      if (!evidence) return { candidate, evidence, score: null };
      const { distanceKm, text, time } = evidence;
      const weight = distanceKm === null ? 0 : settings.geographyWeight;
      const geography = distanceKm === null ? 0 : 100 * Math.exp(-distanceKm / settings.scaleKm);
      return { candidate, evidence, score: (25 * text + weight * geography + 10 * time) / (35 + weight) };
    });
    const ranking = settings === baseline ? rankMatches(source, candidates, baseline).map(match => match.candidate.id) :
      scored.filter(pair => pair.evidence && pair.evidence.text >= settings.textMinimum && pair.score >= settings.overallMinimum)
        .sort((a, b) => b.score - a.score || b.evidence.completeness - a.evidence.completeness ||
          (a.candidate.id < b.candidate.id ? -1 : Number(a.candidate.id > b.candidate.id)))
        .slice(0, 5).map(pair => pair.candidate.id);
    const positive = candidates.some(candidate => candidate.expected);
    const rank = ranking.findIndex(id => candidates.find(candidate => candidate.id === id).expected) + 1;
    return { id, positive, rank,
      pairs: scored.map(({ candidate, evidence, score }) => ({
        id: candidate.id, expected: candidate.expected, scenario: candidate.scenario,
        returned: ranking.includes(candidate.id), eligible: !!evidence, text: evidence?.text, score,
        distanceKm: evidence?.distanceKm, daysElapsed: evidence?.daysElapsed,
        textPass: !!evidence && evidence.text >= settings.textMinimum,
        overallPass: score !== null && score >= settings.overallMinimum,
      })),
    };
  });
  return { settings, ...summarize(rows), rows };
}

export function summarize(rows) {
  let tp = 0, fp = 0, fn = 0, top = 0, reciprocal = 0, positiveQueries = 0;
  for (const { positive, rank, pairs } of rows) {
    positiveQueries += Number(positive);
    top += Number(rank === 1);
    reciprocal += rank ? 1 / rank : 0;
    for (const { expected, returned } of pairs) {
      tp += Number(expected && returned);
      fp += Number(!expected && returned);
      fn += Number(expected && !returned);
    }
  }
  const ratio = (value, total) => total ? value / total : null;
  return { tp, fp, fn, positiveQueries, precision: ratio(tp, tp + fp), recall: ratio(tp, tp + fn),
    f1: ratio(2 * tp, 2 * tp + fp + fn), top1: ratio(top, positiveQueries), mrr: ratio(reciprocal, positiveQueries) };
}

export function chooseOnValidation(cases) {
  const numerical = value => value ?? -1;
  const changes = settings => Object.keys(baseline).filter(key => baseline[key] !== settings[key]).length;
  const ordered = configurations.map((settings, index) => {
    const report = evaluate(cases, index === 0 ? baseline : settings);
    const { rows, ...summary } = report;
    return { ...summary, index };
  }).sort((a, b) => numerical(b.f1) - numerical(a.f1) || numerical(b.mrr) - numerical(a.mrr) ||
    numerical(b.recall) - numerical(a.recall) || changes(a.settings) - changes(b.settings) || a.index - b.index);
  return ordered;
}

function randomGenerator(seed) {
  return () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 2 ** 32;
  };
}

export function pairedIntervals(reference, challenger, replicates = bootstrapReplicates) {
  if (reference.length !== challenger.length ||
      reference.some((row, i) => row.id !== challenger[i].id || row.positive !== challenger[i].positive)) {
    throw new Error('Bootstrap rows must use the same query order and labels.');
  }
  const samples = { baseline: {}, selected: {}, difference: {} };
  for (const series of Object.values(samples)) for (const metric of metricNames) series[metric] = [];
  const strata = [true, false].map(value => reference.flatMap((row, index) => row.positive === value ? [index] : []));
  const random = randomGenerator(20261211);
  for (let iteration = 0; iteration < replicates; iteration++) {
    const positions = strata.flatMap(stratum => stratum.map(() => stratum[Math.floor(random() * stratum.length)]));
    const a = summarize(positions.map(index => reference[index]));
    const b = summarize(positions.map(index => challenger[index]));
    for (const metric of metricNames) {
      if (a[metric] !== null) samples.baseline[metric].push(a[metric]);
      if (b[metric] !== null) samples.selected[metric].push(b[metric]);
      if (a[metric] !== null && b[metric] !== null) samples.difference[metric].push(b[metric] - a[metric]);
    }
  }
  return Object.fromEntries(Object.entries(samples).map(([name, series]) => [name,
    Object.fromEntries(Object.entries(series).map(([metric, values]) => {
      values.sort((a, b) => a - b);
      // Degenerate samples and frequently undefined ratios do not support informative intervals.
      if (values.length < 0.95 * replicates || values[0] === values.at(-1)) return [metric, null];
      return [metric, [values[Math.floor(0.025 * (values.length - 1))], values[Math.ceil(0.975 * (values.length - 1))]]];
    }))]));
}
