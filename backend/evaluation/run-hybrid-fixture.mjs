import { writeFile, mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import sharp from 'sharp';
import { rankMatches } from '../dist/matching-score.js';
import { validatedVisual } from '../dist/visual-analysis.js';

// Fixed, synthetic object illustrations. The labels are annotations of the fixture, not model predictions.
const unknown = { category: null, brand: null, colors: null, shape: null, material: null, patterns: null, features: null };
const objects = {
  blueBag: { category: 'bag', colors: ['blue'], shape: 'rectangular', material: 'fabric', features: ['zipper'] },
  blueTote: { category: 'bag', colors: ['blue'], shape: 'square', material: 'leather', features: ['handle'] },
  greenBag: { category: 'bag', colors: ['green'], shape: 'rectangular', material: 'fabric', features: ['zipper'] },
  redBottle: { category: 'bottle', colors: ['red'], shape: 'cylindrical', material: 'metal', patterns: ['striped'] },
  redDecoy: { category: 'bottle', colors: ['red'], shape: 'cylindrical', material: 'plastic', patterns: ['spotted'] },
  violetBottle: { category: 'bottle', colors: ['purple'], shape: 'cylindrical', material: 'glass', patterns: ['solid'] },
  blackUmbrella: { category: 'umbrella', colors: ['black'], shape: 'irregular', material: 'fabric', features: ['handle'] },
  grayUmbrella: { category: 'umbrella', colors: ['gray'], shape: 'irregular', material: 'plastic', features: ['strap'] },
  whiteCase: { category: 'electronics', colors: ['white'], shape: 'oval', material: 'plastic', features: ['scratched'] },
  pinkCase: { category: 'electronics', colors: ['pink'], shape: 'rectangular', material: 'plastic', features: ['button'] },
  blackNotebook: { category: 'stationery', colors: ['black'], shape: 'rectangular', material: 'paper', patterns: ['checked'] },
  blackNotebookBack: { category: 'stationery', colors: ['black'], shape: 'rectangular', material: 'paper', patterns: ['solid'] },
  purpleNotebook: { category: 'stationery', colors: ['purple'], shape: 'rectangular', material: 'paper', patterns: ['checked'] },
  sparse: { category: 'bag', colors: ['blue'] },
};
const palette = { blue: '#315fbe', green: '#279564', red: '#c6384e', purple: '#855aca',
  black: '#292635', gray: '#8a8fa1', white: '#eeeef2', pink: '#ea7ea4' };
const cases = [
  ['sacoche', 'blueBag', [['blueBag', .79, true], ['blueTote', .86], ['redBottle', .52]]],
  ['gourde', 'redBottle', [['redBottle', .82, true], ['redDecoy', .86], ['violetBottle', .59]]],
  ['parapluie', 'blackUmbrella', [['blackUmbrella', .78, true], ['grayUmbrella', .83], ['pinkCase', .54]]],
  ['boitier', 'whiteCase', [['whiteCase', .84, true], ['pinkCase', .86], ['blackNotebook', .49]]],
  ['carnet', 'blackNotebook', [['blackNotebookBack', .74, true], ['purpleNotebook', .82], ['grayUmbrella', .55]]],
  ['photo-manquante', 'blueBag', [[null, .84, true], ['sparse', .80], ['blackNotebook', .52]]],
  ['sac-sans-paire', 'blueBag', [['blueTote', .81], ['greenBag', .92], ['violetBottle', .54]]],
  ['contraste-faible-sans-paire', 'sparse', [['blueBag', .81], ['blueTote', .78], [null, .48]]],
];

function bodyArt(object, oblique) {
  const color = palette[object.colors[0]];
  const x = oblique ? 5 : 0;
  const detail = object.features?.[0];
  if (object.category === 'bottle') return `
    <rect x="131" y="58" width="57" height="202" rx="19" fill="${color}" stroke="#29252d" stroke-width="2"/>
    <rect x="143" y="44" width="33" height="20" rx="6" fill="#323442"/>
    ${object.patterns?.[0] === 'striped' ? '<path d="M132 123h55m-55 21h55m-55 21h55" stroke="#f9eddf" stroke-width="5"/>' : ''}
    ${object.patterns?.[0] === 'spotted' ? '<path d="M146 131h1m17 20h1m-21 26h1m27 6h1" stroke="#ffead2" stroke-width="7" stroke-linecap="round"/>' : ''}
    <path d="M${145+x} 76v28" stroke="#fff" opacity=".22" stroke-width="8" stroke-linecap="round"/>`;
  if (object.category === 'umbrella') return `
    <path d="M64 151Q84 53 160 54Q232 55 255 151Q218 127 191 152Q160 130 127 152Q100 128 64 151Z" fill="${color}" stroke="#252437" stroke-width="3"/>
    <path d="M160 53v157${detail === 'handle' ? 'q0 25 22 17' : ''}" fill="none" stroke="#656875" stroke-width="6" stroke-linecap="round"/>`;
  if (object.category === 'electronics') return `
    <rect x="86" y="106" width="149" height="102" rx="${object.shape === 'oval' ? 45 : 10}" fill="${color}" stroke="#373644" stroke-width="2"/>
    <path d="M96 143h128" stroke="#999" stroke-width="2"/>
    ${detail === 'scratched' ? '<path d="m177 174 19-9" stroke="#777" stroke-width="2"/>' : '<circle cx="160" cy="177" r="6" fill="#665262"/>'}`;
  if (object.category === 'stationery') return `
    <rect x="97" y="66" width="127" height="186" rx="7" fill="${color}" stroke="#252536" stroke-width="3"/>
    <path d="M111 67v184" stroke="#d7ccbc" stroke-width="6"/>
    ${object.patterns?.[0] === 'checked' ? '<path d="M125 97h81m-81 19h81m-81 20h81m-81 20h81m-81 20h81m-81 20h81m-71-111v110m20-110v110m20-110v110m19-110v110" stroke="#dfcfda" opacity=".55" fill="none"/>' : ''}`;
  return `
    ${detail === 'handle' ? '<path d="M128 118q0-67 63-67q16 4 16 67" stroke="#313140" stroke-width="8" fill="none"/>' : ''}
    <rect x="${object.shape === 'square' ? 92 : 69}" y="104" width="${object.shape === 'square' ? 138 : 182}" height="132" rx="15" fill="${color}" stroke="#252d4a" stroke-width="3"/>
    ${detail === 'zipper' ? '<path d="M86 126h146" stroke="#e1dfec" stroke-width="4"/><path d="M221 126v15" stroke="#e1dfec" stroke-width="4"/>' : ''}`;
}

async function illustrated(input, angle) {
  if (!input) return undefined;
  const sample = objects[input];
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="320" height="320"><rect width="320" height="320" fill="${angle ? '#dfd9cf' : '#f8f2e9'}"/>
    <ellipse cx="160" cy="253" rx="93" ry="15" fill="#615665" opacity=".18"/>
    <g transform="${angle ? 'rotate(-14 160 160) translate(20 9) scale(.9)' : ''}">${bodyArt(sample, angle)}</g></svg>`;
  return { png: await sharp(Buffer.from(svg)).png().toBuffer(), labels: validatedVisual({ ...unknown, ...sample }) };
}

const location = { latitude: 43.61714, longitude: 7.06451 };
export const thresholds = { textMinimum: 50, overallMinimum: 60 };

export async function buildHybridFixtures(selected = cases.map(([id]) => id)) {
  const prepared = [];
  for (const [id, object, entries] of cases) {
    if (!selected.includes(id)) continue;
    const source = { id, owner: id, type: 'LOST', status: 'ACTIVE', eventDate: '2026-03-16', location, vector: [1, 0],
      picture: await illustrated(object, false) };
    const candidates = [];
    for (const [index, [picture, cosine, expected = false]] of entries.entries()) {
      const candidateId = `${id}-${index + 1}`;
      candidates.push({ ...source, id: candidateId, owner: candidateId, type: 'FOUND', expected,
        vector: [cosine, Math.sqrt(1 - cosine ** 2)], picture: await illustrated(picture, true) });
    }
    prepared.push({ source, candidates });
  }
  return prepared;
}

export function evaluateHybrid(prepared, enabled) {
  let tp = 0, fp = 0, fn = 0, top = 0, reciprocal = 0, positiveQueries = 0;
  const rows = prepared.map(({ source, candidates }) => {
    const evidence = match => enabled ? match : { ...match, visualAttributes: undefined };
    const ranking = rankMatches(evidence(source), candidates.map(evidence), thresholds);
    const position = ranking.findIndex(result => result.candidate.expected) + 1;
    if (candidates.some(candidate => candidate.expected)) {
      positiveQueries++;
      top += Number(position === 1);
      reciprocal += position ? 1 / position : 0;
      fn += Number(!position);
    }
    for (const result of ranking) result.candidate.expected ? tp++ : fp++;
    return { query: source.id, ranking: ranking.map(({ candidate, score, visual }) =>
      ({ id: candidate.id, expected: candidate.expected, score, visual })) };
  });
  return { tp, fp, fn, precision: tp / (tp + fp), recall: tp / (tp + fn), f1: 2 * tp / (2 * tp + fp + fn),
    top1: top / positiveQueries, mrr: reciprocal / positiveQueries, rows };
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const outputDir = process.argv[2];
  if (outputDir) await mkdir(outputDir, { recursive: true });
  const fixtures = await buildHybridFixtures();
  let images = 0;
  for (const { source, candidates } of fixtures) for (const record of [source, ...candidates]) {
    if (!record.picture) continue;
    images++;
    record.visualAttributes = record.picture.labels;
    if (outputDir) await writeFile(join(outputDir, record.id + (record === source ? '-lost' : '') + '.png'), record.picture.png);
  }
  console.log(JSON.stringify({ kind: 'illustrations, hand-assigned visual attributes and controlled text cosines',
    images, queries: fixtures.length, thresholds, textOnly: evaluateHybrid(fixtures, false), hybrid: evaluateHybrid(fixtures, true) }, null, 2));
}
