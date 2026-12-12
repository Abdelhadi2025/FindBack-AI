import assert from 'node:assert/strict';
import { test } from 'node:test';
import { assessObject, incompatibleObjects } from './object-taxonomy.js';
import { cosineSimilarity, detailRankingPolicy, multimodalPolicy, rankMatches, scoreMatch, type MatchInput } from './matching-score.js';
import { validatedCurrentVisual } from './visual-analysis.js';
import { EmbeddingError, embeddingDimensions, embeddingModel, openAIEmbed, publicEmbeddingInput, readMatchingConfig } from './embeddings.js';

const location = { latitude: 43.61714, longitude: 7.06451 };
const lost: MatchInput = { id: 'a', owner: 'one', type: 'LOST', status: 'ACTIVE', eventDate: '2024-03-30', location, vector: [1, 0] };
const found: MatchInput = { ...lost, id: 'b', owner: 'two', type: 'FOUND' };
const defaults = { textMinimum: 50, overallMinimum: 60 };

test('normalizes bilingual names and abstains on ambiguous, negated and mixed object mentions', () => {
  assert.equal(assessObject('ÉCOUTEURS blancs').text, 'earbuds');
  assert.equal(assessObject('Housse d’ordinateur').text, 'laptop_sleeve');
  assert.equal(assessObject('Blue laptop-sleeve').text, 'laptop_sleeve');
  assert.equal(assessObject('White running shoes').text, 'shoe');
  assert.equal(assessObject('Clés dans la poche de la veste').text, undefined);
  assert.equal(assessObject('Pas une veste').text, undefined);
  assert.equal(assessObject('Wicker basket').text, undefined);
  assert.equal(assessObject('Objet trouvé', 'Voir https://example.test/jacket').text, undefined);
  assert.equal(assessObject('Veste', `Voir (https://example.test/baskets), baskets@example.test ${'a'.repeat(1900)}`).text, 'jacket');
  assert.equal(assessObject('Veste', 'Il s’agit de baskets de sport').text, undefined);
});

test('rejects the jacket–sneakers regression with corroborated specific photos and abstains on a partial view', () => {
  const shared = { category: 'clothing', shape: 'irregular', brand: null, patterns: null, features: null, observability: 'clear' };
  const jacket = validatedCurrentVisual({ ...shared, objectSubtype: 'jacket', material: 'leather', colors: ['black'] })!;
  const sneaker = validatedCurrentVisual({ ...shared, objectSubtype: 'sneaker', material: 'rubber', colors: ['black', 'silver'] })!;
  const source = { ...lost, visualAttributes: jacket, object: assessObject('Jacket cuir noir', '', jacket) };
  const cosine = .657;
  const candidate = { ...found, eventDate: '2024-04-01', vector: [cosine, Math.sqrt(1 - cosine ** 2)],
    visualAttributes: sneaker, object: assessObject('Jacket', '', sneaker) };
  assert.equal(candidate.object.conflict, true);
  assert.equal(scoreMatch(source, candidate, defaults)?.score.toFixed(2), '73.94');
  assert.equal(scoreMatch(source, candidate, { textMinimum: 0, overallMinimum: 0 }, multimodalPolicy), null);
  const partial = { ...sneaker, observability: 'partial' as const };
  const ambiguous = assessObject('Jacket', '', partial);
  assert.equal(ambiguous.conflict, false);
  assert.equal(incompatibleObjects(source.object, ambiguous), false);
  assert.equal(incompatibleObjects(source.object, assessObject('Jacket')), false);
  assert.equal(incompatibleObjects(assessObject('Objet', '', jacket), assessObject('Objet', '', sneaker)), false);
});

test('object floor uses text and usable visual evidence before geography and time', () => {
  const withCosine = (cosine: number) => ({ ...found, vector: [cosine, Math.sqrt(1 - cosine ** 2)] });
  assert(scoreMatch(lost, withCosine(.55), defaults));
  assert.equal(scoreMatch(lost, withCosine(.55), defaults, multimodalPolicy), null);
  const justOver = scoreMatch(lost, withCosine(.59), defaults, multimodalPolicy)!;
  assert(Math.abs(justOver.objectScore! - 59) < 1e-8);
  assert.equal(justOver.completeness, 70);
  const trueMatch = scoreMatch(lost, found, defaults, multimodalPolicy)!;
  assert.equal(trueMatch.objectScore, 100);
});

test('reranks generic photo agreements without inflating scores, changing eligibility or losing the text fallback', () => {
  const picture = validatedCurrentVisual({ category: 'bag', objectSubtype: 'backpack', observability: 'clear',
    colors: ['black'], shape: 'rectangular', material: 'fabric', brand: null, patterns: null, features: ['strap'] })!;
  const source = { ...lost, visualAttributes: picture };
  const generic = { ...found, id: 'generic', visualAttributes: { ...picture, material: null } };
  const alternate = { ...found, id: 'alternate', visualAttributes: { ...picture, colors: ['black', 'gray'] } };
  const missing = { ...found, id: 'missing' };
  const baseline = rankMatches(source, [generic, alternate], defaults, multimodalPolicy);
  const revised = rankMatches(source, [generic, alternate], defaults, detailRankingPolicy);
  assert.deepEqual(baseline.map(match => match.candidate.id), ['generic', 'alternate']);
  assert.deepEqual(revised.map(match => match.candidate.id), ['alternate', 'generic']);
  for (const result of revised) {
    const before = baseline.find(match => match.candidate.id === result.candidate.id)!;
    assert.equal(result.score, before.score);
    assert.equal(result.objectScore, before.objectScore);
    assert.equal(result.completeness, before.completeness);
    assert(result.rankingScore! <= result.score);
    assert.equal(result.rankingEvidence, 'DISTINCTIVE_DETAILS_LIMITED');
  }
  const [unpictured] = rankMatches(source, [missing], defaults, detailRankingPolicy);
  assert.equal(unpictured.rankingScore, unpictured.score);
  assert.equal(unpictured.completeness, 70);
  assert.equal(unpictured.rankingEvidence, 'NO_COMPARABLE_VISUAL');
  const lower = ['c', 'd', 'e', 'f'].map(id => ({ ...generic, id, vector: [.9, Math.sqrt(1 - .9 ** 2)] }));
  const pool = [generic, alternate, ...lower];
  assert.deepEqual(rankMatches(source, pool, defaults, detailRankingPolicy).map(match => match.candidate.id).sort(),
    rankMatches(source, pool, defaults, multimodalPolicy).map(match => match.candidate.id).sort());
  const distinctive = { ...picture, features: ['strap', 'sticker'] };
  const [supported] = rankMatches({ ...source, visualAttributes: distinctive },
    [{ ...generic, visualAttributes: distinctive }], defaults, detailRankingPolicy);
  assert.equal(supported.rankingScore, supported.score);
  assert.equal(supported.rankingEvidence, undefined);
});

test('scores civil dates, approximate distance, text and missing visual evidence using the specified weights', () => {
  const exact = scoreMatch(lost, found, defaults)!;
  assert.equal(exact.score, 100);
  assert.equal(exact.completeness, 70);
  assert.deepEqual(exact.weights, { text: 25 / 70, geography: 0.5, time: 10 / 70, visual: 0 });
  assert.equal(exact.visual, null);
  const next = scoreMatch(lost, { ...found, eventDate: '2024-03-31', location: { ...location, latitude: location.latitude + 0.1 } }, defaults)!;
  assert.equal(next.daysElapsed, 1);
  assert(next.distanceKm! > 11.1 && next.distanceKm! < 11.2);
  assert.equal(next.time, 100 * Math.exp(-1 / 7));
  assert.equal(next.geography, 100 * Math.exp(-next.distanceKm! / 20));
  assert.equal(scoreMatch({ ...lost, location: undefined }, found, defaults)?.completeness, 35);
  assert.equal(scoreMatch(found, lost, defaults)?.score, 100);
  assert.equal(scoreMatch(lost, { ...found, location: { latitude: 51, longitude: 7 } }, defaults), null);
});

test('rejects hard constraints and applies both independent thresholds before rounding', () => {
  for (const candidate of [
    { ...found, owner: lost.owner }, { ...found, type: 'LOST' as const }, { ...found, status: 'CLOSED' as const },
    { ...found, eventDate: '2024-03-29' }, { ...found, eventDate: '2024-02-31' }, { ...found, vector: [0, 0] },
  ]) assert.equal(scoreMatch(lost, candidate, { textMinimum: 0, overallMinimum: 0 }), null);
  const boundary = { ...found, vector: [0.5, Math.sqrt(0.75)] };
  const score = scoreMatch(lost, boundary, { textMinimum: 0, overallMinimum: 0 })!;
  assert(Math.abs(score.text - 50) < 1e-10);
  assert(scoreMatch(lost, boundary, { textMinimum: score.text, overallMinimum: score.score }));
  assert.equal(scoreMatch(lost, boundary, { textMinimum: score.text + 1e-10, overallMinimum: 0 }), null);
  assert.equal(scoreMatch(lost, boundary, { textMinimum: 0, overallMinimum: score.score + 1e-10 }), null);
  assert.equal(scoreMatch(lost, { ...found, vector: [-1, 0] }, { textMinimum: 0, overallMinimum: 0 })?.text, 0);
  assert.equal(scoreMatch(lost, found, { textMinimum: 100, overallMinimum: 100 })?.score, 100);
  const overallBoundary = scoreMatch(lost, { ...found, location: { latitude: 49, longitude: 7 } }, { textMinimum: 50, overallMinimum: 0 })!;
  assert(overallBoundary.score < 60);
  assert.equal(scoreMatch(lost, { ...found, location: { latitude: 49, longitude: 7 } }, defaults), null);
  assert.equal(cosineSimilarity([NaN], [1]), null);
});

test('ranks tied matches by completeness and stable ID, returning up to five results', () => {
  const candidates = ['9', '8', '7', '6', '5', '4'].map(id => ({ ...found, id }));
  candidates.push({ ...found, id: '0', location: undefined });
  const matches = rankMatches(lost, candidates, defaults);
  assert.deepEqual(matches.map(({ candidate }) => candidate.id), ['4', '5', '6', '7', '8']);
});

test('provider configuration is opt-in and accepts both endpoint threshold values', () => {
  assert.equal(readMatchingConfig({ OPENAI_API_KEY: 'synthetic-only' }).key, undefined);
  assert.deepEqual(readMatchingConfig({ MATCH_MIN_TEXT_SCORE: '0', MATCH_MIN_OVERALL_SCORE: '100' }), {
    key: undefined, requested: false, textMinimum: 0, overallMinimum: 100, callsPerDay: 150, callsPerAccountPerDay: 30,
  });
  assert.throws(() => readMatchingConfig({ MATCH_MIN_TEXT_SCORE: '100.1' }));
  assert.throws(() => readMatchingConfig({ AI_EMBEDDING_CALLS_PER_DAY: '0' }));
});

test('sends only sanitized public text to the provider and validates model, vector and transient errors', async () => {
  const source = { title: 'Clés  contact@example.test', description: 'Anneau +33 6 01 02 03 04 https://example.test/a', privateDetails: 'confidentiel' };
  const input = publicEmbeddingInput(source)!;
  assert.deepEqual(JSON.parse(input.text), { title: 'Clés', description: 'Anneau' });
  assert.equal(input.key, publicEmbeddingInput({ title: 'Clés', description: 'Anneau' })?.key);
  assert.equal(publicEmbeddingInput({ title: 'x@example.test', description: '' }), null);
  // This vector exercises the response contract without calling OpenAI.
  const fixture = Array.from({ length: embeddingDimensions }, (_, index) => Number(index === 0));
  const embed = openAIEmbed('local-test-credential', async (url, init) => {
    assert.equal(url, 'https://api.openai.com/v1/embeddings');
    assert.equal(init?.redirect, 'error');
    assert(init?.signal instanceof AbortSignal);
    assert.deepEqual(JSON.parse(String(init?.body)), {
      model: embeddingModel, input: input.text, dimensions: embeddingDimensions, encoding_format: 'float',
    });
    return Response.json({ model: embeddingModel, data: [{ index: 0, embedding: fixture }] });
  });
  assert.deepEqual(await embed(input.text), fixture);
  const rejects = (response: () => Response, transient: boolean) => assert.rejects(openAIEmbed('local-test-credential',
    async () => response())(input.text), error => error instanceof EmbeddingError && error.transient === transient);
  await rejects(() => new Response(null, { status: 429 }), true);
  await rejects(() => new Response(null, { status: 401 }), false);
  await rejects(() => new Response(' '.repeat(65_537)), false);
  await rejects(() => Response.json({ model: embeddingModel, data: [{ index: 0, embedding: [1] }] }), false);
});
