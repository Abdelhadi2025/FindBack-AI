import assert from 'node:assert/strict';
import { test } from 'node:test';
import { scoreMatch, type MatchInput } from './matching-score.js';
import { compareVisual, openAIAnalyzePhoto, readVisualConfig, validatedCurrentVisual, validatedVisual, VisualError, visualModel } from './visual-analysis.js';

const unknown = { category: null, colors: null, brand: null, shape: null, material: null, patterns: null, features: null };
const sampleAttributes = { ...unknown, category: 'bag', colors: ['blue', 'black'], shape: 'rectangular', material: 'fabric' };
const currentAttributes = { ...sampleAttributes, objectSubtype: 'laptop_sleeve', observability: 'clear' };

test('visual provider is opt-in and uses the pinned structured request with no client content except the image', async () => {
  const config = readVisualConfig({ OPENAI_VISUAL_API_KEY: 'test-credential' });
  assert.equal(config.key, undefined);
  assert.equal(config.callsPerDay, 20);
  assert.equal(config.dailyBudgetMicros, 80_000);
  assert.throws(() => readVisualConfig({ AI_VISUAL_DAILY_BUDGET_MICROS: '-1' }));
  const analyze = openAIAnalyzePhoto('test-credential', async (url, init) => {
    assert.equal(url, 'https://api.openai.com/v1/responses');
    assert.equal(init?.redirect, 'error');
    const body = JSON.parse(String(init?.body));
    assert.equal(body.model, visualModel);
    assert.equal(body.store, false);
    assert.deepEqual(body.reasoning, { effort: 'none' });
    assert.equal(body.max_output_tokens, 512);
    assert.match(body.instructions, /untrusted data/i);
    assert.equal(body.text.format.strict, true);
    assert(body.text.format.schema.required.includes('objectSubtype'));
    assert(body.text.format.schema.required.includes('observability'));
    assert.deepEqual(body.input, [{ role: 'user', content: [
      { type: 'input_image', detail: 'high', image_url: 'data:image/webp;base64,AA==' },
    ] }]);
    return Response.json({ model: visualModel, status: 'completed',
      output: [{ type: 'message', content: [{ type: 'output_text', text: JSON.stringify(currentAttributes) }] }] });
  });
  assert.deepEqual(await analyze(Buffer.from([0])), { ...currentAttributes, colors: ['black', 'blue'] });
});

test('malformed, incomplete, refused and oversized visual responses are rejected', async () => {
  const responses = [
    new Response(' '.repeat(32_769)),
    Response.json({ model: visualModel, status: 'completed', output: [{ type: 'message', content: [{ type: 'refusal' }] }] }),
    Response.json({ model: visualModel, status: 'incomplete', output: [] }),
    Response.json({ model: visualModel, status: 'completed',
      output: [{ type: 'message', content: [{ type: 'output_text', text: [JSON.stringify(sampleAttributes)] }] }] }),
    Response.json({ model: visualModel, status: 'completed',
      output: [{ type: 'message', content: [{ type: 'output_text', text: JSON.stringify({ ...sampleAttributes, brand: 'personal text' }) }] }] }),
    Response.json({ model: visualModel, status: 'completed',
      output: [{ type: 'message', content: [{ type: 'output_text', text: JSON.stringify(sampleAttributes) }] }] }),
  ];
  for (const response of responses) {
    await assert.rejects(openAIAnalyzePhoto('test-credential', async () => response)(Buffer.from([0])),
      error => error instanceof VisualError && !error.transient);
  }
  await assert.rejects(openAIAnalyzePhoto('test-credential', async () => new Response(null, { status: 429 }))(Buffer.from([0])),
    error => error instanceof VisualError && error.transient);
  assert.equal(validatedVisual({ ...sampleAttributes, colors: [] }), null);
  assert.equal(validatedVisual({ ...sampleAttributes, colors: Array(1) }), null);
  assert.equal(validatedVisual({ ...sampleAttributes, extraneous: 'hidden text' }), null);
});

test('accepts legacy fields only through the compatible validator and bounds v2 object evidence', () => {
  assert(validatedVisual(sampleAttributes));
  assert.equal(validatedCurrentVisual(sampleAttributes), null);
  assert.equal(validatedCurrentVisual({ ...currentAttributes, objectSubtype: 'arbitrary text' }), null);
  assert.equal(validatedCurrentVisual({ ...currentAttributes, observability: 'multiple' }), null);
  assert(validatedCurrentVisual({ ...unknown, objectSubtype: null, observability: 'multiple' }));
  assert(validatedCurrentVisual({ ...currentAttributes, observability: 'partial' }));
});

test('partial set overlap is available for evaluation without turning partial matches into exact matches', () => {
  const left = validatedVisual(sampleAttributes)!;
  const right = validatedVisual({ ...sampleAttributes, colors: ['blue', 'white'] })!;
  assert.deepEqual(compareVisual(left, right), { compared: 4, matched: 3, score: 75 });
  assert.deepEqual(compareVisual(left, right, undefined, true), { compared: 4, matched: 3, score: 100 * (3 + 1 / 3) / 4 });
});

test('unknowns and sparse evidence do not lift a score, and real differences can yield zero', () => {
  const base = { id: 'a', owner: 'a', type: 'LOST', status: 'ACTIVE', eventDate: '2026-03-16',
    location: { latitude: 43.61714, longitude: 7.06451 }, vector: [1, 0] } satisfies MatchInput;
  const found: MatchInput = { ...base, id: 'b', owner: 'b', type: 'FOUND' };
  const config = { textMinimum: 50, overallMinimum: 60 };
  const sparse = validatedVisual({ ...unknown, category: 'bag', colors: ['black'] })!;
  for (const [compared, visualAttributes] of [unknown, { ...unknown, category: 'bag' }, sparse].entries()) {
    const noEvidence = scoreMatch({ ...base, visualAttributes }, { ...found, visualAttributes }, config)!;
    assert.equal(noEvidence.visual, null);
    assert.equal(noEvidence.completeness, 70);
    assert.deepEqual(noEvidence.visualEvidence, { compared, matched: compared });
    assert.deepEqual(noEvidence.weights, { visual: 0, text: 25 / 70, geography: 35 / 70, time: 10 / 70 });
  }
  const minimum = { ...sparse, shape: 'rectangular' };
  const atMinimum = scoreMatch({ ...base, visualAttributes: minimum }, { ...found, visualAttributes: minimum }, config)!;
  assert.equal(atMinimum.visual, 100);
  assert.equal(atMinimum.completeness, 100);
  assert.equal(atMinimum.weights.visual, 0.3);
  const picture = validatedVisual(sampleAttributes)!;
  const same = validatedVisual({ ...sampleAttributes, colors: ['black', 'blue', 'blue'] })!;
  const other = validatedVisual({ ...unknown, category: 'electronics', shape: 'square', colors: ['silver'], material: 'metal' })!;
  assert.deepEqual(compareVisual(picture, same), { compared: 4, matched: 4, score: 100 });
  const hybrid = scoreMatch({ ...base, visualAttributes: picture }, { ...found, visualAttributes: other }, config)!;
  assert.equal(hybrid.visual, 0);
  assert.equal(hybrid.score, 70);
  assert.equal(hybrid.completeness, 100);
  assert.deepEqual(hybrid.weights, { visual: 0.3, text: 0.25, geography: 0.35, time: 0.1 });
  assert(scoreMatch({ ...base, visualAttributes: picture }, { ...found, visualAttributes: other }, { ...config, overallMinimum: 70 }));
  assert.equal(scoreMatch({ ...base, visualAttributes: picture }, { ...found, visualAttributes: other },
    { ...config, overallMinimum: 70.001 }), null);
  assert.equal(scoreMatch({ ...base, visualAttributes: same }, { ...found, vector: [0, 1], visualAttributes: same }, config), null);
});
