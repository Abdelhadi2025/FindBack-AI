import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { campusZones } from '../dist/listing-options.js';
import { publicEmbeddingInput } from '../dist/embeddings.js';
import { testObjects, validationObjects } from './pilot-fixtures.mjs';

function civilDate(day) {
  return new Date(Date.UTC(2026, 2, day)).toISOString().slice(0, 10);
}

function buildSplit(objects, split, offset) {
  return objects.map(([category, title, paraphrase, description, truth, lookalike], index) => {
    const id = `${split}-${String(index + 1).padStart(2, '0')}`;
    const block = Math.floor(index / 3);
    const date = 2 + (index + offset) % 10;
    const location = campusZones[(block + offset) % campusZones.length];
    const hasMatch = index < 24;
    const unrelated = objects.slice(index + 1).concat(objects.slice(0, index))
      .find(object => object[0] !== category);
    const anotherLookalike = objects.slice(index + 1).concat(objects.slice(0, index))
      .find(object => object[0] === category);
    const candidates = [
      hasMatch ? [category, paraphrase, truth, 'genuine'] :
        [category, anotherLookalike[1], anotherLookalike[4], 'same-category'],
      [category, paraphrase, lookalike, 'lookalike'],
      [unrelated[0], unrelated[1], unrelated[5], 'unrelated'],
    ].map(([category, title, description, scenario], role) => {
      // Rotate each role through the same metadata slots within each three-query block.
      const slot = (index + role) % 3;
      const location = campusZones[(block + 2 * slot + offset) % campusZones.length];
      const days = (3 * block + slot + offset) % 15;
      const candidateId = `${id}-${slot + 1}`;
      return { id: candidateId, owner: candidateId, type: 'FOUND', status: 'ACTIVE',
        category, location, eventDate: civilDate(date + days), title, description,
        scenario, expected: scenario === 'genuine' };
    }).sort((a, b) => a.id.localeCompare(b.id));
    return { id, source: { id, owner: id, type: 'LOST', status: 'ACTIVE', category,
      location, eventDate: civilDate(date), title, description }, candidates };
  });
}

export function pilotCorpus() {
  return { validation: buildSplit(validationObjects, 'validation', 0), test: buildSplit(testObjects, 'test', 3) };
}

export function inputKeys(cases) {
  return new Set(cases.flatMap(({ source, candidates }) =>
    [source, ...candidates].map(record => publicEmbeddingInput(record).key)));
}

export function fixtureDigest(cases) {
  return createHash('sha256').update(JSON.stringify(cases)).digest('hex');
}

export async function pilotFreeze({ validation, test }) {
  const protocol = await readFile(new URL('./pilot-metrics.mjs', import.meta.url), 'utf8');
  return { validation: fixtureDigest(validation), test: fixtureDigest(test),
    protocol: fixtureDigest(protocol.replace(/\r\n/g, '\n')) };
}
